export function withConnectTimeout<T extends string | undefined>(url: T): T;
export function migrateDeploy(opts: {
  run: () => { status: number | null; output: string };
  wait: (ms: number) => Promise<unknown>;
  log: (message: string) => void;
  attempts?: number;
  pauseSeconds?: number;
}): Promise<boolean>;
