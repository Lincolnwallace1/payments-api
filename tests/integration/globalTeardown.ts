export default async () => {
  const containers = (globalThis as Record<string, unknown>).__CONTAINERS__ as { stop(): Promise<unknown> }[];
  await Promise.all((containers ?? []).map((c) => c.stop()));
};
