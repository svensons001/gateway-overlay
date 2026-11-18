const net = require("node:net");

const socketPath = process.env.OPENCLAW_ASKPASS_SOCKET;
const prompt = process.argv.slice(2).join(" ");

if (!socketPath) process.exit(1);

const socket = net.createConnection(socketPath);
let buffer = "";
const timeout = setTimeout(() => {
  socket.destroy();
  process.exit(1);
}, 10000);

socket.setEncoding("utf8");
socket.once("connect", () => {
  socket.write(JSON.stringify({ prompt }) + "\n");
});
socket.on("data", chunk => {
  buffer += chunk;
  const newline = buffer.indexOf("\n");
  if (newline < 0) return;
  clearTimeout(timeout);
  try {
    const reply = JSON.parse(buffer.slice(0, newline));
    socket.end();
    process.stdout.write(String(reply.password || "") + "\n", () => process.exit(0));
  } catch {
    process.exit(1);
  }
});
socket.once("error", () => process.exit(1));
