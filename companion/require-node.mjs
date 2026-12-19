// Plain JavaScript, so it runs on any Node.js: fail with a clear fix before
// a `.ts` entry point fails with "Unknown file extension .ts". Keep the
// version in step with MIN_NODE in doctor-checks.ts (a test checks it).
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  console.error(`FAIL  Node.js: ${process.versions.node} cannot run the render companion; 22.18 or newer is needed.`);
  console.error("      fix: brew install node@24  # or download from https://nodejs.org");
  process.exit(1);
}
