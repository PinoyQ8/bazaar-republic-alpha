module.exports = {
  apps: [
    {
      name: "bzr-ttl-sentinel",
      script: "scripts/bzr-ttl-keeper.ts",
      cwd: __dirname,
      interpreter: "node",
      exec_mode: "fork",
      node_args: "--import tsx --dns-result-order=ipv4first",
      instances: 1,
      autorestart: true,
      exp_backoff_restart_delay: 5000,
      watch: false,
      max_memory_restart: "400M",
      env: {
        NODE_ENV: "production",
        SOROBAN_RPC_URL: "https://rpc.testnet.minepi.com",
        NEXT_PUBLIC_SOROBAN_RPC_URL: "https://rpc.testnet.minepi.com",
      },
    },
  ],
};
