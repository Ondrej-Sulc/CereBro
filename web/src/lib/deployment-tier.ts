export function isBetaEnvironment(): boolean {
  const explicitEnv = [
    process.env.NEXT_PUBLIC_APP_ENV,
    process.env.APP_ENV,
    process.env.RAILWAY_ENVIRONMENT_NAME,
  ]
    .filter((value): value is string => Boolean(value))
    .map((value) => value.toLowerCase());

  if (explicitEnv.some((value) => ["beta", "dev", "preview", "staging"].includes(value))) {
    return true;
  }

  return process.env.VERCEL_ENV === "preview" || process.env.RAILWAY_GIT_BRANCH === "dev";
}
