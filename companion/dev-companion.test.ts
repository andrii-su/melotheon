import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { companionArgs, devOrigins, nodeRunsTypeScript, PORT_IN_USE_EXIT } from "./dev-companion.ts";

describe("dev companion", () => {
  it("needs a Node.js that runs .ts files without flags", () => {
    expect(nodeRunsTypeScript("22.12.0")).toBe(false);
    expect(nodeRunsTypeScript("22.17.1")).toBe(false);
    expect(nodeRunsTypeScript("22.18.0")).toBe(true);
    expect(nodeRunsTypeScript("24.1.0")).toBe(true);
    expect(nodeRunsTypeScript("20.19.0")).toBe(false);
  });

  it("allows the dev server's own origins and stops with it", () => {
    expect(companionArgs("/app/companion/main.ts", devOrigins(5173))).toEqual([
      "/app/companion/main.ts", "--exit-with-stdin",
      "--allow-origin", "http://127.0.0.1:5173", "--allow-origin", "http://localhost:5173",
    ]);
  });
});

describe("companion process", () => {
  const entry = fileURLToPath(new URL("./main.ts", import.meta.url));
  const exitOf = (child: ChildProcess) => new Promise<number | null>((resolve) => child.on("exit", (code) => resolve(code)));

  it("exits with PORT_IN_USE_EXIT when its port is taken", async () => {
    const taken = createServer();
    await new Promise<void>((resolve) => taken.listen(0, "127.0.0.1", resolve));
    try {
      const child = spawn(process.execPath, [entry, "--mock", "--port", String((taken.address() as AddressInfo).port)], { stdio: "ignore" });
      expect(await exitOf(child)).toBe(PORT_IN_USE_EXIT);
    } finally {
      await new Promise<void>((resolve) => taken.close(() => resolve()));
    }
  });

  it("stops when its stdin closes (the dev server went away)", async () => {
    const child = spawn(process.execPath, [entry, "--mock", "--port", "0", "--exit-with-stdin"], { stdio: ["pipe", "pipe", "ignore"] });
    await new Promise((resolve) => child.stdout?.once("data", resolve));
    child.stdin?.end();
    expect(await exitOf(child)).toBe(0);
  });
});
