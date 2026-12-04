import { describe, expect, it } from "vitest";
import vm from "node:vm";
import { cleanToolData, injectToolShim, localReferences, looksLikeHtml, TOOL_STORAGE_MESSAGE } from "./htmlTools";

const scriptOf = (html: string) => /<script>([\s\S]*?)<\/script>/.exec(html)![1];

/** Runs the injected script in a fake window and returns it plus what it posted to the parent. */
function run(data: Record<string, string>) {
  const posted: unknown[] = [];
  const timers = new Map<number, () => void>();
  let n = 0;
  const win: Record<string, unknown> = {};
  win.parent = { postMessage: (m: unknown, origin: string) => posted.push({ m, origin }) };
  const ctx = vm.createContext({ window: win, parent: win.parent, setTimeout: (f: () => void) => (timers.set(++n, f), n), clearTimeout: (id: number) => timers.delete(id), Proxy, Object, String });
  vm.runInContext(scriptOf(injectToolShim("<html><head></head></html>", data, "https://intranet.test")), ctx);
  return { win, posted, flush: () => { const due = [...timers.values()]; timers.clear(); due.forEach(f => f()); } };
}

describe("injectToolShim", () => {
  it("goes right after <head>, keeping the doctype first", () => {
    const out = injectToolShim("<!DOCTYPE html><html lang=en><head><title>x</title></head></html>", {}, "https://a.test");
    expect(out.startsWith("<!DOCTYPE html><html lang=en><head><script>")).toBe(true);
    expect(out).toContain("</script><title>x</title>");
  });

  it("falls back to <html>, then the doctype, then the very start", () => {
    expect(injectToolShim("<html><body>x</body></html>", {}, "o").startsWith("<html><script>")).toBe(true);
    expect(injectToolShim("<!doctype html><p>x", {}, "o").startsWith("<!doctype html><script>")).toBe(true);
    expect(injectToolShim("<p>x</p>", {}, "o").startsWith("<script>")).toBe(true);
    expect(injectToolShim("<header>x</header>", {}, "o").startsWith("<script>")).toBe(true);
  });

  it("can't be broken out of by saved data", () => {
    const out = injectToolShim("<head></head>", { k: "</script><script>alert(1)</script>" }, "o");
    expect(out.match(/<\/script>/g)).toHaveLength(1);
  });

  it("gives the page a working localStorage that reports changes to the intranet page", () => {
    const { win, posted, flush } = run({ saved: "1" });
    const ls = win.localStorage as Storage & Record<string, string>;
    expect(ls.getItem("saved")).toBe("1");
    expect(ls.saved).toBe("1");
    ls.setItem("a", "2" as string);
    ls.b = "3";
    expect(ls.length).toBe(3);
    expect(ls.key(1)).toBe("a");
    ls.removeItem("saved");
    flush();
    expect(posted).toEqual([{ m: { type: TOOL_STORAGE_MESSAGE, data: { a: "2", b: "3" } }, origin: "https://intranet.test" }]);
    expect(ls.getItem("missing")).toBeNull();
  });

  it("keeps sessionStorage in memory only", () => {
    const { win, posted, flush } = run({});
    (win.sessionStorage as Storage).setItem("x", "1");
    flush();
    expect((win.sessionStorage as Storage).getItem("x")).toBe("1");
    expect(posted).toEqual([]);
  });
});

describe("cleanToolData", () => {
  it("keeps string values only", () => {
    expect(cleanToolData({ a: "1", b: 2, c: null })).toEqual({ a: "1" });
    expect(cleanToolData([1])).toBeNull();
    expect(cleanToolData("x")).toBeNull();
  });
});

describe("localReferences", () => {
  it("lists files the upload depends on, but not web links or inline data", () => {
    const html = `<script src="app.js"></script><script src="https://cdn.test/x.js"></script>
      <link rel="stylesheet" href="./style.css"><img src="data:image/png;base64,AA"><img src='logo.png'><a href="other.html">`;
    expect(localReferences(html)).toEqual(["app.js", "./style.css", "logo.png"]);
  });
});

describe("looksLikeHtml", () => {
  it("tells an HTML page from other text", () => {
    expect(looksLikeHtml("<!DOCTYPE html><html>")).toBe(true);
    expect(looksLikeHtml("<div>hi</div>")).toBe(true);
    expect(looksLikeHtml("name,price\nx,1")).toBe(false);
  });
});
