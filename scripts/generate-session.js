#!/usr/bin/env node
/**
 * Interactive Telegram StringSession generator.
 *
 *   npm run session
 *
 * Produces the TELEGRAM_SESSION value for .env.local.
 * Requires TELEGRAM_API_ID and TELEGRAM_API_HASH (from my.telegram.org).
 *
 * SECURITY: the printed session grants FULL access to your Telegram account.
 * Never share it or commit it to git.
 */
const readline = require("node:readline/promises");
const { stdin: input, stdout: output } = require("node:process");

async function main() {
  const rl = readline.createInterface({ input, output });

  const apiId = Number(process.env.TELEGRAM_API_ID) || Number(await rl.question("Telegram API ID: "));
  const apiHash = process.env.TELEGRAM_API_HASH || (await rl.question("Telegram API hash: "));
  const phone = process.env.TELEGRAM_PHONE || (await rl.question("Phone number (intl. format, e.g. +15551234567): "));

  if (!apiId || !apiHash || !phone) {
    console.error("All three values are required.");
    process.exit(1);
  }

  const { TelegramClient } = require("teleproto");
  const { StringSession } = require("teleproto/sessions");
  const { Logger } = require("teleproto/extensions");

  const client = new TelegramClient(new StringSession(""), apiId, apiHash, {
    connectionRetries: 3,
    baseLogger: new Logger("error"),
  });

  await client.start({
    phoneNumber: async () => phone,
    password: async () => rl.question("2FA password (leave empty if none): "),
    phoneCode: async () => rl.question("Login code you received: "),
    onError: (err) => console.error("Auth error:", err.message ?? err),
  });

  const session = client.session.save() ?? "";
  console.log("\n==================== TELEGRAM_SESSION ====================");
  console.log(session.toString());
  console.log("==========================================================\n");
  console.log("Put the line above into your .env.local / environment.");
  await client.disconnect();
  rl.close();
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
