import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { card, COLORS, noticeCard } from "../ui.js";
import { checkMetaHealth } from "./health.js";

/** /health — checks Mimi's own connection to the Meta ads manager. */
export const healthCommand = {
  data: new SlashCommandBuilder().setName("health").setDescription("Check that Mimi is still connected to the Meta ads manager"),

  async handle(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const h = await checkMetaHealth();

    if (!h.configured) {
      return interaction.editReply({
        embeds: [noticeCard(`Meta isn't set up: missing ${h.missing.map((m) => `\`${m}\``).join(" and ")} in my environment.`, { title: "❌ Not connected", color: COLORS.error })],
      });
    }

    const fields = [];
    const t = h.token;
    const expiry = t.expiresAt === undefined ? "" : t.expiresAt ? ` · expires <t:${Math.floor(Date.parse(t.expiresAt) / 1000)}:R>` : " · never expires";
    fields.push({
      name: `${t.ok && !t.error ? "✅" : "❌"} Access token`,
      value: (t.ok ? `Valid${t.name ? ` (${t.name})` : ""}${expiry}${t.error ? `\n${t.error}` : ""}` : t.error).slice(0, 1024),
    });
    for (const a of h.accounts) {
      fields.push({
        name: `${a.ok && a.healthy ? "✅" : a.ok ? "⚠️" : "❌"} ${a.ok ? a.name : a.id}`.slice(0, 256),
        value: (a.ok ? `${a.id} · ${a.status} · ${a.currency} · ${a.timezone}` : a.error).slice(0, 1024),
      });
    }

    return interaction.editReply({
      embeds: [
        card({
          title: h.ok ? "✅ Meta ads manager: connected" : "⚠️ Meta ads manager: needs attention",
          fields,
          color: h.ok ? COLORS.brand : COLORS.error,
          showAuthor: false,
        }),
      ],
    });
  },
};
