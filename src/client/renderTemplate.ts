/**
 * 将后端返回的 JSX 代码注入固定模板，生成可在 iframe 中渲染的完整 HTML。
 */
const PAGE_STYLE = `html, body, #root { height: 100%; margin: 0; }
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto,
          "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif;
      }`

const ERROR_HANDLER = `<script>
      window.addEventListener('error', function (e) {
        var el = document.createElement('pre');
        el.style.cssText =
          'position:fixed;inset:0;margin:0;padding:16px;background:#1e1e2e;color:#f38ba8;' +
          'white-space:pre-wrap;font:13px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;' +
          'z-index:99999;overflow:auto;';
        el.textContent = '渲染出错：\\n' + (e.message || '未知错误');
        document.body.appendChild(el);
      });
    </script>`

/**
 * 数据模型 SDK：仅在有数据模型时注入。
 * 任何 fetch 异常都静默降级（console.warn + 返回空值），保证组件无数据也能渲染。
 */
function appDbSdk(appId: string): string {
  return `<script>
      window.AppDB = {
        async request(method, path, body) {
          try {
            const r = await fetch(path, {
              method,
              headers: { 'Content-Type': 'application/json' },
              body: body ? JSON.stringify(body) : undefined,
            });
            const d = await r.json();
            if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status);
            return d;
          } catch (e) {
            console.warn('[AppDB] request failed:', e);
            return null;
          }
        },
        list(table) {
          return this.request('GET', '/apps/${appId}/api/' + table).then((d) => (d && d.rows) || []);
        },
        create(table, row) {
          return this.request('POST', '/apps/${appId}/api/' + table, row).then((d) => (d && d.row) || null);
        },
        update(table, id, row) {
          return this.request('PATCH', '/apps/${appId}/api/' + table + '/' + id, row).then((d) => (d && d.row) || null);
        },
        remove(table, id) {
          return this.request('DELETE', '/apps/${appId}/api/' + table + '/' + id).then((d) => (d && d.ok) || false);
        },
      };
    </script>`
}

export function renderTemplate(code: string, opts?: { appId?: string }): string {
  const sdk = opts?.appId ? appDbSdk(opts.appId) : ''
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>
      ${PAGE_STYLE}
    </style>
  </head>
  <body>
    ${sdk}
    <div id="root"></div>
    <script src="${window.location.origin}/vendor/react.production.min.js"></script>
    <script src="${window.location.origin}/vendor/react-dom.production.min.js"></script>
    <script src="${window.location.origin}/vendor/babel.min.js"></script>
    <script type="text/babel">
${code}
    </script>
    ${ERROR_HANDLER}
  </body>
</html>`
}

/**
 * 导出用自包含 HTML：结构与预览模板一致，但 React/ReactDOM/Babel 全部走 unpkg CDN。
 */
export function renderExportHtml(code: string): string {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>
      ${PAGE_STYLE}
    </style>
  </head>
  <body>
    <div id="root"></div>
    <script crossorigin src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
    <script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
    <script crossorigin src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
    <script type="text/babel">
${code}
    </script>
    ${ERROR_HANDLER}
  </body>
</html>`
}
