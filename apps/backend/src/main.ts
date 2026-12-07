// The Blind Hat backend. It reads the chain and checks public data only:
// it never holds a member's keys, so it cannot see or change any pick.
import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 8787);

createServer((req, res) => {
  if (req.url === "/healthz") {
    res.writeHead(200, { "content-type": "text/plain" }).end("ok");
    return;
  }
  res.writeHead(404).end();
}).listen(port, () => console.log(`backend listening on ${port}`));
