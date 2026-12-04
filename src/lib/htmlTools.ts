/**
 * Uploaded HTML tools: a single HTML file a department made (e.g. with Claude) that runs on its page.
 * The file is served sandboxed (an opaque origin, see /api/tools/[id]/html), so it can't read the
 * intranet's session or call the intranet as the viewer. Sandboxed pages can't use localStorage either,
 * so a small script is put first in the page: localStorage keeps working, and what the tool saves is
 * sent to the intranet page around it, which stores it for that person (table tool_storage).
 */

export const HTML_TOOL_BUCKET = "department-tools";
export const MAX_HTML_TOOL_BYTES = 5 * 1024 * 1024;
/** What a tool may save per person (JSON size); the database allows 1 MB. */
export const MAX_TOOL_DATA_BYTES = 900 * 1024;
/** postMessage type between the tool and the intranet page. */
export const TOOL_STORAGE_MESSAGE = "gmx-tool-storage";

/** Sandbox flags for both the iframe and the CSP header: scripts, forms, pop-ups, downloads. No same-origin, no top navigation. */
export const SANDBOX = "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads";

export const htmlToolPath = (department: string, linkId: string) => `${department}/${linkId}.html`;
export const htmlToolUrl = (department: string, linkId: string) => `/departments/${department}/tools/${linkId}`;

export type ToolData = Record<string, string>;

/** Only string → string entries (what localStorage holds). */
export function cleanToolData(value: unknown): ToolData | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out: ToolData = {};
  for (const [k, v] of Object.entries(value)) if (typeof v === "string") out[k] = v;
  return out;
}

/** JSON that is safe inside a <script> element. */
const scriptJson = (v: unknown) =>
  JSON.stringify(v).replace(/[<\u2028\u2029]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

function shim(data: ToolData, parentOrigin: string) {
  return `<script>(function(){
var data=${scriptJson(data)},to=${scriptJson(parentOrigin)},timer=null;
function send(){timer=null;try{parent.postMessage({type:${scriptJson(TOOL_STORAGE_MESSAGE)},data:data},to)}catch(e){}}
function changed(){if(timer)clearTimeout(timer);timer=setTimeout(send,300)}
function storage(store,save){var has=function(k){return Object.prototype.hasOwnProperty.call(store,k)};
var api={getItem:function(k){k=String(k);return has(k)?store[k]:null},
setItem:function(k,v){store[String(k)]=String(v);save()},
removeItem:function(k){delete store[String(k)];save()},
clear:function(){for(var k in store)delete store[k];save()},
key:function(i){var keys=Object.keys(store);return i<keys.length?keys[i]:null}};
return new Proxy(api,{get:function(t,p){if(p==="length")return Object.keys(store).length;if(typeof p!=="string"||p in t)return t[p];return has(p)?store[p]:undefined},
set:function(t,p,v){if(typeof p==="string"&&!(p in t))api.setItem(p,v);return true},
deleteProperty:function(t,p){if(typeof p==="string")api.removeItem(p);return true}});}
try{Object.defineProperty(window,"localStorage",{value:storage(data,changed),configurable:true})}catch(e){}
try{Object.defineProperty(window,"sessionStorage",{value:storage({},function(){}),configurable:true})}catch(e){}
})();</script>`;
}

/** Puts the storage script first in the document (after <head>, <html> or the doctype, never before the doctype). */
export function injectToolShim(html: string, data: ToolData, parentOrigin: string): string {
  const script = shim(data, parentOrigin);
  for (const re of [/<head(\s[^>]*)?>/i, /<html(\s[^>]*)?>/i, /<!doctype[^>]*>/i]) {
    const m = re.exec(html);
    if (m) {
      const at = m.index + m[0].length;
      return html.slice(0, at) + script + html.slice(at);
    }
  }
  return script + html;
}

/**
 * Things in an uploaded file that won't work when it runs alone: scripts, styles or images from other
 * files next to it (only one file is uploaded). Full https:// links and inline data are fine.
 */
export function localReferences(html: string): string[] {
  const found = new Set<string>();
  const re = /<(?:script|img|link|iframe|source)\b[^>]*?\s(?:src|href)\s*=\s*["']?([^"'\s>]+)/gi;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const ref = m[1];
    if (/^(https?:|data:|blob:|mailto:|tel:|#|\/\/)/i.test(ref) || ref.startsWith("{")) continue;
    found.add(ref);
  }
  return [...found].slice(0, 5);
}

export const looksLikeHtml = (text: string) => /<(!doctype\s+html|html|head|body|script|div|main|form|table|style)\b/i.test(text.slice(0, 20000));
