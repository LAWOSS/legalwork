import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { shouldAllowMainWindowPermission } from "./media-permissions.mjs";
import { createShutdownGuard } from "./shutdown-guard.mjs";

test("media permissions allow secondary app webContents on local origin and reject empty origins or unlisted permissions", () => {
  const secondary = { id: 22 };
  const foreign = { id: 99 };
  const isAppWebContents = (wc) => wc?.id === 11 || wc?.id === 22;

  assert.equal(shouldAllowMainWindowPermission({
    webContents: secondary,
    permission: "clipboard-read",
    origin: "http://127.0.0.1:5173/",
    details: {},
    isAppWebContents,
  }), true);

  assert.equal(shouldAllowMainWindowPermission({
    webContents: secondary,
    permission: "geolocation",
    origin: "http://127.0.0.1:5173/",
    details: {},
    isAppWebContents,
  }), false);

  assert.equal(shouldAllowMainWindowPermission({
    webContents: secondary,
    permission: "clipboard-read",
    origin: "",
    details: {},
    isAppWebContents,
  }), false);

  assert.equal(shouldAllowMainWindowPermission({
    webContents: foreign,
    permission: "clipboard-read",
    origin: "http://127.0.0.1:5173/",
    details: {},
    isAppWebContents,
  }), false);
});

test("shutdown guard skips prompt when webContents is crashed or event is already defaultPrevented", async () => {
  let executed = 0;
  const crashedWindow = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isMinimized: () => false,
    close() {},
    webContents: {
      isCrashed: () => true,
      async executeJavaScript() {
        executed += 1;
        return true;
      },
    },
  });

  const guard = createShutdownGuard({
    getWindows: () => [crashedWindow],
    isQuitting: () => false,
    shouldSkipClose: () => false,
  });

  assert.equal(await guard.confirm("close"), true);
  assert.equal(executed, 0);

  const healthyWindow = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isMinimized: () => false,
    close() {},
    webContents: {
      isCrashed: () => false,
      async executeJavaScript() {
        executed += 1;
        return false;
      },
    },
  });
  const protectGuard = createShutdownGuard({
    getWindows: () => [healthyWindow],
    isQuitting: () => false,
    shouldSkipClose: () => false,
  });
  protectGuard.protect(healthyWindow);

  let preventedCalls = 0;
  healthyWindow.emit("close", {
    defaultPrevented: true,
    preventDefault() {
      preventedCalls += 1;
    },
  });
  assert.equal(preventedCalls, 0);
  assert.equal(executed, 0);
});
