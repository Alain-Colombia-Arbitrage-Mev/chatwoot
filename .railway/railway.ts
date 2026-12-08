import {
  defineRailway,
  github,
  postgres,
  preserve,
  project,
  redis,
  service,
  volume,
} from "railway/iac";

export default defineRailway(() => {
  const chatwoot = github("Alain-Colombia-Arbitrage-Mev/chatwoot", {
    branch: "develop",
    checkSuites: false,
  });

  const db = postgres("Postgres", { region: "iad" });
  db.deploy = { multiRegionConfig: { iad: { numReplicas: 1 } } };
  db.networking = { privateNetworkEndpoint: "postgres" };

  const cache = redis("Redis", { region: "iad" });
  cache.deploy = {
    multiRegionConfig: { iad: { numReplicas: 1 } },
    startCommand:
      '/bin/sh -c "rm -rf $RAILWAY_VOLUME_MOUNT_PATH/lost+found/ && exec docker-entrypoint.sh redis-server --requirepass $REDIS_PASSWORD --save 60 1 --dir $RAILWAY_VOLUME_MOUNT_PATH"',
  };
  cache.networking = { privateNetworkEndpoint: "redis" };

  const redisVolume = volume("redis-volume", {
    alerts: { usage: { "100": {}, "80": {}, "95": {} } },
    allowOnlineResize: true,
    region: "iad",
    sizeMB: 5000,
  });

  const postgresVolume = volume("postgres-volume", {
    alerts: { usage: { "100": {}, "80": {}, "95": {} } },
    allowOnlineResize: true,
    region: "iad",
    sizeMB: 5000,
  });

  const chatwootEnv = {
    RAILS_ENV: "production",
    NODE_ENV: "production",
    SECRET_KEY_BASE: preserve(),
    RAILS_LOG_TO_STDOUT: "enabled",
    RAILS_SERVE_STATIC_FILES: "true",
    FRONTEND_URL: "https://web-production-84dfa902.up.railway.app",
    FORCE_SSL: "true",
    ENABLE_ACCOUNT_SIGNUP: "false",
    ACTIVE_STORAGE_SERVICE: "local",
    VIPS_BLOCK_UNTRUSTED: "1",
    RAILS_MAX_THREADS: "5",
    LOG_LEVEL: "info",
    POSTGRES_HOST: db.env.PGHOST,
    POSTGRES_USERNAME: db.env.POSTGRES_USER,
    POSTGRES_PASSWORD: db.env.POSTGRES_PASSWORD,
    POSTGRES_DATABASE: db.env.POSTGRES_DB,
    POSTGRES_PORT: "5432",
    REDIS_URL: cache.env.REDIS_URL,
    REDIS_PASSWORD: cache.env.REDIS_PASSWORD,
    RAILWAY_DOCKERFILE_PATH: "docker/Dockerfile",
  };

  const web = service("web", {
    source: chatwoot,
    build: { buildEnvironment: "V3", builder: "DOCKERFILE" },
    start:
      '/bin/sh -c "POSTGRES_STATEMENT_TIMEOUT=600s bundle exec rails db:chatwoot_prepare && bundle exec rails ip_lookup:setup && bin/rails server -p $PORT -e $RAILS_ENV"',
    replicas: { iad: 1 },
    env: chatwootEnv,
  });

  const worker = service("worker", {
    source: chatwoot,
    build: { buildEnvironment: "V3", builder: "DOCKERFILE" },
    start:
      '/bin/sh -c "bundle exec rails ip_lookup:setup && bundle exec sidekiq -C config/sidekiq.yml"',
    replicas: { iad: 1 },
    env: chatwootEnv,
  });

  return project("bubbly-success", {
    variables: { managed: true },
    resources: [db, cache, web, worker, redisVolume, postgresVolume],
  });
});
