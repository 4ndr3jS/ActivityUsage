import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "./globals.css";
import { App } from "./App";
import { installAndroidAPI } from "./android-api";
import "./android.css";

// Keep the component and glass themes aligned with the OS appearance.
const systemDark = matchMedia("(prefers-color-scheme: dark)");

function applySystemTheme(): void {
  const dark = systemDark.matches;
  const rootElement = document.documentElement;
  rootElement.classList.toggle("dark", dark);
  rootElement.classList.toggle("glass-dark", dark);
  rootElement.classList.toggle("light", !dark);
  rootElement.classList.toggle("glass-light", !dark);
  rootElement.dataset.theme = dark ? "glass-dark" : "glass-light";
}

applySystemTheme();
systemDark.addEventListener("change", applySystemTheme);

// Old system WebViews can lag behind the Chromium version bundled with Chrome.
if (!Array.prototype.at) {
  Object.defineProperty(Array.prototype, "at", {
    value(index: number) {
      const length = this.length;
      const offset = index < 0 ? length + index : index;
      return offset < 0 || offset >= length ? undefined : this[offset];
    }
  });
}
if (!Object.hasOwn) {
  Object.defineProperty(Object, "hasOwn", {
    value(object: object, key: PropertyKey) { return Object.prototype.hasOwnProperty.call(object, key); }
  });
}
if (!crypto.randomUUID) {
  Object.defineProperty(crypto, "randomUUID", {
    value() {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
  });
}
if (!AbortSignal.timeout) {
  Object.defineProperty(AbortSignal, "timeout", {
    value(milliseconds: number) {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException("Timeout", "TimeoutError")), milliseconds);
      return controller.signal;
    }
  });
}

// The title bar insets differ: traffic lights sit left on macOS, caption buttons right elsewhere.
if (window.ActivityUsageAndroid) installAndroidAPI(window.ActivityUsageAndroid);
document.documentElement.dataset.platform = window.usageAtlas.platform;

const root = document.getElementById("root");
if (!root) throw new Error("Missing renderer root");
createRoot(root).render(<StrictMode><App /></StrictMode>);
