/**
 * Test double cast: tests hand-build only the members the code under test
 * touches (e.g. two methods of a Playwright Page). Confined to tests.
 */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- caller picks T
export const fake = <T>(value: unknown): T => value as T;
