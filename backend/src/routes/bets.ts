import { Router, Response } from 'express';
import prisma from '../lib/prisma';
import { authMiddleware, adminOnly, AuthRequest } from '../middleware/auth';
import { z } from 'zod';
import { Prisma } from '@prisma/client';

const router = Router();

const RESERVED_CODES = ['ADJ', 'EXC'];
const MAX_ABS_AMOUNT = 100_000_000;
const MAX_BULK_ITEMS = 2000;

const betNumberSchema = z.string().regex(/^([0-9]{2,3}|ADJ|EXC)$/, 'Invalid bet number').transform(val =>
  val === 'ADJ' || val === 'EXC' ? val : val.padStart(3, '0')
);

const amountSchema = z.number({ invalid_type_error: 'Amount must be a number' })
  .int('Amount must be a whole number')
  .refine(v => v !== 0, 'Amount cannot be zero')
  .refine(v => Math.abs(v) <= MAX_ABS_AMOUNT, 'Amount is too large');

const createBetSchema = z.object({
  phaseId: z.string().uuid(),
  number: betNumberSchema,
  amount: amountSchema,
});

const bulkBetSchema = z.object({
  phaseId: z.string().uuid(),
  bets: z.array(z.object({
    number: betNumberSchema,
    amount: amountSchema,
  })).min(1, 'No bets provided').max(MAX_BULK_ITEMS, `Max ${MAX_BULK_ITEMS} bets per request`),
});

const updateBetSchema = z.object({
  amount: amountSchema,
});

class BetValidationError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

function zodMessage(error: z.ZodError) {
  return error.errors.map(e => e.message).join(', ');
}

/**
 * Server-side rules for creating bets (runs inside a transaction):
 * - phase must exist, be active and not settled
 * - ADJ / EXC entries are admin-only
 * - reductions (negative amounts) can never push a number's total below zero
 */
async function assertBetsAllowed(
  tx: Prisma.TransactionClient,
  phaseId: string,
  role: 'ADMIN' | 'COLLECTOR',
  bets: { number: string; amount: number }[]
) {
  if (role !== 'ADMIN' && bets.some(b => RESERVED_CODES.includes(b.number))) {
    throw new BetValidationError('Only admins can create adjustment entries', 403);
  }

  const phase = await tx.gamePhase.findUnique({
    where: { id: phaseId },
    select: { active: true, settlement: { select: { id: true } } },
  });

  if (!phase?.active || phase.settlement) {
    throw new BetValidationError('Phase is not active');
  }

  // Aggregate reductions per regular number
  const reductions = new Map<string, number>();
  for (const b of bets) {
    if (b.amount < 0 && !RESERVED_CODES.includes(b.number)) {
      reductions.set(b.number, (reductions.get(b.number) || 0) + b.amount);
    }
  }
  if (reductions.size === 0) return;

  // Serialize concurrent reductions on the same phase so two requests
  // cannot both pass the check and over-reduce a number.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${phaseId}))`;

  const totals = await tx.bet.groupBy({
    by: ['number'],
    where: { phaseId, number: { in: [...reductions.keys()] } },
    _sum: { amount: true },
  });
  const totalMap = new Map(totals.map(t => [t.number, t._sum.amount?.toNumber() || 0]));

  // Positive bets in the same request count toward the available amount
  for (const b of bets) {
    if (b.amount > 0 && reductions.has(b.number)) {
      totalMap.set(b.number, (totalMap.get(b.number) || 0) + b.amount);
    }
  }

  const invalid: string[] = [];
  for (const [num, reduction] of reductions) {
    const available = totalMap.get(num) || 0;
    if (available + reduction < 0) {
      invalid.push(`${num} (Try: ${Math.abs(reduction)}, Max: ${available})`);
    }
  }
  if (invalid.length) {
    throw new BetValidationError(`Cannot reduce more than available amount for: ${invalid.join(', ')}`);
  }
}

/** Bets in a settled phase are frozen so the ledger stays consistent. */
async function assertBetEditable(betId: string) {
  const bet = await prisma.bet.findUnique({
    where: { id: betId },
    select: { id: true, phase: { select: { settlement: { select: { id: true } } } } },
  });
  if (!bet) throw new BetValidationError('Bet not found', 404);
  if (bet.phase.settlement) throw new BetValidationError('This phase is settled; bets cannot be changed');
}

// Get all bets for a phase
router.get('/phase/:phaseId', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const bets = await prisma.bet.findMany({
      where: { phaseId: req.params.phaseId },
      include: {
        user: {
          select: { username: true },
        },
      },
      orderBy: { timestamp: 'desc' },
    });

    // Flatten the response to include username
    const formattedBets = bets.map(bet => ({
      ...bet,
      username: bet.user.username,
      user: undefined,
    }));

    res.json({ bets: formattedBets });
  } catch (error) {
    console.error('Get bets error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get aggregated bets by number for a phase
router.get('/phase/:phaseId/aggregated', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const aggregated = await prisma.bet.groupBy({
      by: ['number'],
      where: { phaseId: req.params.phaseId },
      _sum: { amount: true },
      orderBy: {
        _sum: { amount: 'desc' },
      },
    });

    const formatted = aggregated.map(item => ({
      number: item.number,
      total: item._sum.amount?.toNumber() || 0,
    }));

    res.json({ aggregated: formatted });
  } catch (error) {
    console.error('Get aggregated bets error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get user's bets for a phase
router.get('/phase/:phaseId/my', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const bets = await prisma.bet.findMany({
      where: {
        phaseId: req.params.phaseId,
        userId: req.user!.id,
      },
      orderBy: { timestamp: 'desc' },
    });
    res.json({ bets });
  } catch (error) {
    console.error('Get my bets error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

function handleBetError(res: Response, error: unknown, context: string) {
  if (error instanceof z.ZodError) {
    return res.status(400).json({ error: zodMessage(error) });
  }
  if (error instanceof BetValidationError) {
    return res.status(error.status).json({ error: error.message });
  }
  console.error(`${context} error:`, error);
  return res.status(500).json({ error: 'Internal server error' });
}

// Create a single bet
router.post('/', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const { phaseId, number, amount } = createBetSchema.parse(req.body);

    const bet = await prisma.$transaction(async (tx) => {
      await assertBetsAllowed(tx, phaseId, req.user!.role, [{ number, amount }]);

      // Increment user's slip ID
      const user = await tx.user.update({
        where: { id: req.user!.id },
        data: { currentSlipId: { increment: 1 } },
        select: { currentSlipId: true },
      });

      return tx.bet.create({
        data: {
          phaseId,
          userId: req.user!.id,
          number,
          amount: new Prisma.Decimal(amount),
          betSlipId: user.currentSlipId,
        },
      });
    });

    res.status(201).json({ bet });
  } catch (error) {
    handleBetError(res, error, 'Create bet');
  }
});

// Bulk create bets
router.post('/bulk', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const { phaseId, bets: betData } = bulkBetSchema.parse(req.body);

    const createdBets = await prisma.$transaction(async (tx) => {
      await assertBetsAllowed(tx, phaseId, req.user!.role, betData);

      // Increment user's slip ID
      const user = await tx.user.update({
        where: { id: req.user!.id },
        data: { currentSlipId: { increment: 1 } },
        select: { currentSlipId: true },
      });

      return tx.bet.createManyAndReturn({
        data: betData.map(bet => ({
          phaseId,
          userId: req.user!.id,
          number: bet.number,
          amount: new Prisma.Decimal(bet.amount),
          betSlipId: user.currentSlipId,
        })),
      });
    });

    res.status(201).json({ bets: createdBets });
  } catch (error) {
    handleBetError(res, error, 'Bulk create bets');
  }
});

// Delete a bet (admin only, not allowed once the phase is settled)
router.delete('/:id', authMiddleware, adminOnly, async (req: AuthRequest, res: Response) => {
  try {
    await assertBetEditable(req.params.id);

    await prisma.bet.delete({
      where: { id: req.params.id },
    });

    res.json({ success: true });
  } catch (error) {
    handleBetError(res, error, 'Delete bet');
  }
});

// Update a bet amount (admin only, not allowed once the phase is settled)
router.patch('/:id', authMiddleware, adminOnly, async (req: AuthRequest, res: Response) => {
  try {
    const { amount } = updateBetSchema.parse(req.body);

    await assertBetEditable(req.params.id);

    const updatedBet = await prisma.bet.update({
      where: { id: req.params.id },
      data: { amount: new Prisma.Decimal(amount) },
    });

    res.json({ bet: updatedBet });
  } catch (error) {
    handleBetError(res, error, 'Update bet');
  }
});

export default router;
