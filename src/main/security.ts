import { app, net, protocol, session, type WebContents } from 'electron';
import { join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Pages are served from lucid://app, a private origin that maps to the bundled
 * files. Nothing is ever loaded from, or sent to, the network.
 */

const SCHEME = 'lucid';
const devServer = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL;
const appOrigin = devServer ? new URL(devServer).origin : `${SCHEME}://app`;

const policy = [
  "default-src 'none'",
  // MediaPipe compiles a local WebAssembly module.
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  // This also blocks the usage logging that is built into MediaPipe.
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** Must run before the app is ready. */
export function registerScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

export const pageUrl = (page: string): string => `${appOrigin}/${page}`;

export function isAppUrl(url: string): boolean {
  try {
    const { protocol: scheme, host } = new URL(url);
    return `${scheme}//${host}` === appOrigin;
  } catch {
    return false;
  }
}

function serveFiles(root: string): void {
  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    const file = normalize(join(root, decodeURIComponent(url.pathname)));
    if (url.host !== 'app' || request.method !== 'GET' || !file.startsWith(root + sep)) {
      return new Response(null, { status: 404 });
    }
    try {
      const response = await net.fetch(pathToFileURL(file).toString(), { bypassCustomProtocolHandlers: true });
      const headers = new Headers(response.headers);
      headers.set('Content-Security-Policy', policy);
      headers.set('X-Content-Type-Options', 'nosniff');
      if (file.endsWith('.wasm')) headers.set('Content-Type', 'application/wasm');
      return new Response(response.body, { status: response.status, headers });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

/**
 * @param mayUseCamera Whether these contents are the active capture page. No
 * other page can open the camera, and no page can open a microphone.
 */
export function secureSession(rendererRoot: string, mayUseCamera: (contents: WebContents) => boolean): void {
  serveFiles(rendererRoot);
  const { defaultSession } = session;
  // Except on macOS, the spelling checker would download a dictionary.
  if (process.platform !== 'darwin') {
    defaultSession.setSpellCheckerDictionaryDownloadURL(`${SCHEME}://app/`);
    defaultSession.setSpellCheckerLanguages([]);
  }
  defaultSession.setSpellCheckerEnabled(false);

  defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    const types = 'mediaTypes' in details ? (details.mediaTypes ?? []) : [];
    const videoOnly = types.length > 0 && types.every((t) => t === 'video');
    callback(permission === 'media' && videoOnly && isAppUrl(details.requestingUrl) && mayUseCamera(contents));
  });
  defaultSession.setPermissionCheckHandler((contents, permission, origin, details) => {
    const video = 'mediaType' in details && details.mediaType === 'video';
    return permission === 'media' && video && contents !== null && isAppUrl(origin) && mayUseCamera(contents);
  });

  defaultSession.webRequest.onBeforeRequest((details, callback) => {
    const { url } = details;
    const local =
      isAppUrl(url) ||
      /^(file|data|blob|devtools|chrome-extension):/.test(url) ||
      (devServer !== undefined && url.startsWith(appOrigin.replace('http', 'ws')));
    if (!local) blockedRequests.push(url);
    callback({ cancel: !local });
  });

  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event) => event.preventDefault());
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });
}

/** Remote requests that were refused. The end-to-end test reads this. */
export const blockedRequests: string[] = [];
