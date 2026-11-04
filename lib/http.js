// Tiny zero-dependency helpers: .env loader, JSON responses, static files, streaming multipart parser.
import fs from "node:fs";
import path from "node:path";

export function loadEnv(file) {
  try {
    for (const raw of fs.readFileSync(file, "utf8").split("\n")) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const i = line.indexOf("=");
      if (i < 0) continue;
      const k = line.slice(0, i).trim();
      let v = line.slice(i + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (!(k in process.env)) process.env[k] = v;
    }
  } catch {}
}

export function json(res, status, body) {
  const s = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(s) });
  res.end(s);
}

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon" };
export function serveStatic(res, root, urlPath) {
  const rel = urlPath === "/" ? "/index.html" : urlPath;
  const file = path.join(root, path.normalize(rel));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end("Not found"); return;
  }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
}

// Streaming multipart/form-data parser. Files are written straight to disk; text fields are collected.
// Resolves { fields: {name: value}, files: {name: {path, filename, size}} }.
export function parseMultipart(req, uploadDir) {
  return new Promise((resolve, reject) => {
    const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(req.headers["content-type"] || "");
    if (!m) return reject(new Error("Not multipart/form-data"));
    const boundary = Buffer.from(`\r\n--${m[1] || m[2]}`);
    const fields = {}, files = {};
    let buf = Buffer.alloc(0);
    let state = "preamble"; // preamble | headers | body
    let part = null; // { name, filename, stream, path, size, chunks }
    const pending = []; // file streams still flushing to disk

    const finishPart = () => {
      if (!part) return;
      if (part.stream) {
        const s = part.stream;
        pending.push(new Promise((r) => s.end(r)));
        files[part.name] = { path: part.path, filename: part.filename, size: part.size };
      }
      else fields[part.name] = Buffer.concat(part.chunks).toString("utf8");
      part = null;
    };

    req.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        if (state === "preamble") {
          // first boundary has no leading CRLF
          const i = buf.indexOf(boundary.subarray(2));
          if (i < 0) return;
          buf = buf.subarray(i + boundary.length - 2);
          state = "headers";
        }
        if (state === "headers") {
          if (buf.subarray(0, 2).toString() === "--") { state = "done"; return; }
          const end = buf.indexOf("\r\n\r\n");
          if (end < 0) return;
          const headers = buf.subarray(0, end).toString("utf8");
          buf = buf.subarray(end + 4);
          const name = /name="([^"]*)"/i.exec(headers)?.[1] || "field";
          const filename = /filename="([^"]*)"/i.exec(headers)?.[1];
          part = { name, filename, size: 0, chunks: [] };
          if (filename !== undefined) {
            part.path = path.join(uploadDir, `${Date.now()}-${filename.replace(/[^\w.-]/g, "_") || "upload"}`);
            part.stream = fs.createWriteStream(part.path);
          }
          state = "body";
        }
        if (state === "body") {
          const i = buf.indexOf(boundary);
          if (i < 0) {
            // keep a tail in case the boundary straddles chunks
            const keep = boundary.length;
            if (buf.length > keep) {
              const out = buf.subarray(0, buf.length - keep);
              if (part.stream) { part.stream.write(out); part.size += out.length; } else part.chunks.push(Buffer.from(out));
              buf = buf.subarray(buf.length - keep);
            }
            return;
          }
          const out = buf.subarray(0, i);
          if (part.stream) { part.stream.write(out); part.size += out.length; } else part.chunks.push(Buffer.from(out));
          finishPart();
          buf = buf.subarray(i + boundary.length);
          state = "headers";
        }
        if (state === "done") return;
      }
    });
    req.on("end", () => { finishPart(); Promise.all(pending).then(() => resolve({ fields, files })); });
    req.on("error", reject);
  });
}
