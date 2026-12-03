// PM2 config for the 3 isolated MGBadin sites.
// Installed on the server at /srv/mgbadin/ecosystem.config.cjs
// Each site runs as its own Linux user, from its own checkout, with its own .env.
const sites = [
  { name: 'mgbadin-site1', dir: 'site1', user: 'mgb1' }, // mgbadin.top
  { name: 'mgbadin-site2', dir: 'site2', user: 'mgb2' }, // 2.mgbadin.top
  { name: 'mgbadin-site3', dir: 'site3', user: 'mgb3' }, // 3.mgbadin.top
];

module.exports = {
  apps: sites.map((s) => ({
    name: s.name,
    cwd: `/srv/mgbadin/${s.dir}/backend`,
    script: 'dist/index.js',
    uid: s.user,
    gid: s.user,
    exec_mode: 'fork',
    instances: 1,
    max_memory_restart: '250M',
    env: {
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      // PORT, DATABASE_URL, JWT_SECRET, CORS_ORIGIN come from backend/.env (chmod 600, owned by the site user)
    },
    out_file: `/var/log/mgbadin/${s.dir}.out.log`,
    error_file: `/var/log/mgbadin/${s.dir}.err.log`,
    time: true,
  })),
};
