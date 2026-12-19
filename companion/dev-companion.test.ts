import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CompanionProcess, companionArgs, controlAllowed, devOrigins, nodeRunsTypeScript, PORT_IN_USE_EXIT, type CompanionState } from "./dev-companion.ts";

const entry = fileURLToPath(new URL("./main.ts", import.meta.url));
const quiet = () => {};

async function until(process: CompanionProcess, state: CompanionState): Promise<void> {
  for (let tries = 0; tries < 200 && process.status().state !== state; tries++) await new Promise((resolve) => setTimeout(resolve, 25));
  expect(process.status().state).toBe(state);
}

describe("dev companion helpers", () => {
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

  it("accepts control requests only from the app", () => {
    const origins = devOrigins(1420);
    expect(controlAllowed({ headers: { "x-melotheon": "1", origin: "http://127.0.0.1:1420" } }, origins)).toBe(true);
    expect(controlAllowed({ headers: { "x-melotheon": "1" } }, origins)).toBe(true);
    expect(controlAllowed({ headers: { "x-melotheon": "1", origin: "https://evil.example" } }, origins)).toBe(false);
    expect(controlAllowed({ headers: { origin: "http://127.0.0.1:1420" } }, origins)).toBe(false);
  });
});

describe("CompanionProcess", () => {
  it("starts the companion, keeps its log, and stops it", async () => {
    const companion = new CompanionProcess(entry, quiet);
    expect((await companion.start(1420, ["--mock", "--port", "0"])).state).toBe("starting");
    await until(companion, "running");
    expect(companion.status().log[0]).toMatch(/^Melotheon render companion on .*mock/);
    expect((await companion.start(1420, ["--mock", "--port", "0"])).state).toBe("running");
    expect(companion.stop().state).toBe("stopped");
  });

  it("reports another companion on the port as elsewhere", async () => {
    const taken = createServer();
    await new Promise<void>((resolve) => taken.listen(0, "127.0.0.1", resolve));
    try {
      const companion = new CompanionProcess(entry, quiet);
      await companion.start(1420, ["--mock", "--port", String((taken.address() as AddressInfo).port)]);
      await until(companion, "elsewhere");
    } finally {
      await new Promise<void>((resolve) => taken.close(() => resolve()));
    }
  });

  it("reports an engine that exits with an error, with its output", async () => {
    const companion = new CompanionProcess(entry, quiet);
    await companion.start(1420, ["--no-such-option"]);
    await until(companion, "exited");
    expect(companion.status().error).toContain("exit code");
    expect(companion.status().log.join("\n")).toContain("no-such-option");
  });

  it("refuses to start on a Node.js that cannot run it", async () => {
    const status = await new CompanionProcess(entry, quiet, "22.12.0").start(1420);
    expect(status).toMatchObject({ state: "unavailable", error: expect.stringContaining("22.18") });
  });
});

describe("companion process", () => {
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
