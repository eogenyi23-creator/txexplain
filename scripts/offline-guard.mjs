/**
 * Node preload used only as an offline proof: it is passed via
 *   node --import ./scripts/offline-guard.mjs ...
 * and makes every outbound network attempt throw, so any command run with it
 * demonstrably made no network call. Not imported by the app.
 */

import dns from "node:dns";
import net from "node:net";
import http from "node:http";
import https from "node:https";

const deny = (what) => () => {
  throw new Error(`offline guard: ${what} attempted a network call`);
};

globalThis.fetch = deny("fetch");
dns.lookup = deny("dns.lookup");
net.Socket.prototype.connect = deny("net.connect");
http.request = deny("http.request");
https.request = deny("https.request");
