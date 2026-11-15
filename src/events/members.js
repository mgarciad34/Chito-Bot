const { Events, AuditLogEvent } = require('discord.js');
const db = require('../lib/db');
const antiraid = require('../modules/antiraid');
const verification = require('../modules/verification');
const { sendLog } = require('../lib/modlog');
const { embed, Colors, fillTemplate } = require('../lib/utils');

async function sendWelcome(member, template, color) {
	const config = db.guild(member.guild.id).welcome;
	const channel = config.channelId ? member.guild.channels.cache.get(config.channelId) : null;
	if (!channel?.isTextBased()) return;
	await channel.send({
		embeds: [embed(color).setDescription(fillTemplate(template, member)).setThumbnail(member.user.displayAvatarURL())],
		allowedMentions: { users: [member.id] },
	}).catch(() => null);
}

module.exports = [
	{
		name: Events.GuildMemberAdd,
		async execute(member) {
			const ageDays = Math.floor((Date.now() - member.user.createdTimestamp) / 86_400_000);
			await sendLog(member.guild, embed(Colors.success)
				.setAuthor({ name: member.user.tag, iconURL: member.user.displayAvatarURL() })
				.setDescription(`📥 ${member} ha entrado al servidor.\nCuenta creada <t:${Math.floor(member.user.createdTimestamp / 1000)}:R>${ageDays < 7 ? ' ⚠️ **cuenta nueva**' : ''}`)
				.setFooter({ text: `ID: ${member.id} · Miembros: ${member.guild.memberCount}` }));

			if (await antiraid.onJoin(member)) return;
			if (await verification.onJoin(member)) return;

			const config = db.guild(member.guild.id);
			// Sin verificación, los roles automáticos se dan al entrar
			if (!config.verification.enabled && config.welcome.autoRoleIds.length) {
				const roles = config.welcome.autoRoleIds.filter((id) => member.guild.roles.cache.has(id));
				if (roles.length) await member.roles.add(roles, 'Roles automáticos').catch(() => null);
			}
			if (config.welcome.enabled) await sendWelcome(member, config.welcome.message, Colors.success);
		},
	},
	{
		name: Events.GuildMemberRemove,
		async execute(member) {
			await sendLog(member.guild, embed(Colors.danger)
				.setAuthor({ name: member.user.tag, iconURL: member.user.displayAvatarURL() })
				.setDescription(`📤 **${member.user.tag}** ha salido del servidor.`)
				.setFooter({ text: `ID: ${member.id} · Miembros: ${member.guild.memberCount}` }));
			const config = db.guild(member.guild.id).welcome;
			if (config.leaveEnabled) await sendWelcome(member, config.leaveMessage, Colors.danger);
		},
	},
	{
		name: Events.GuildMemberUpdate,
		async execute(oldMember, newMember) {
			if (oldMember.partial) return;
			const changes = [];
			if (oldMember.nickname !== newMember.nickname) {
				changes.push(`**Apodo:** ${oldMember.nickname ?? '—'} → ${newMember.nickname ?? '—'}`);
			}
			const added = newMember.roles.cache.filter((r) => !oldMember.roles.cache.has(r.id));
			const removed = oldMember.roles.cache.filter((r) => !newMember.roles.cache.has(r.id));
			if (added.size) changes.push(`**Roles añadidos:** ${added.map((r) => `${r}`).join(' ')}`);
			if (removed.size) changes.push(`**Roles quitados:** ${removed.map((r) => `${r}`).join(' ')}`);
			if (!changes.length) return;
			await sendLog(newMember.guild, embed(Colors.info)
				.setAuthor({ name: newMember.user.tag, iconURL: newMember.user.displayAvatarURL() })
				.setDescription(`👤 Cambios en ${newMember}\n${changes.join('\n')}`)
				.setFooter({ text: `ID: ${newMember.id}` }));
		},
	},
	{
		// Registra baneos hechos a mano desde Discord (no desde el bot)
		name: Events.GuildBanAdd,
		async execute(ban) {
			const logs = await ban.guild.fetchAuditLogs({ type: AuditLogEvent.MemberBanAdd, limit: 1 }).catch(() => null);
			const entry = logs?.entries.first();
			if (entry?.executorId === ban.client.user.id) return;
			await sendLog(ban.guild, embed(Colors.danger)
				.setTitle('🔨 Baneo manual')
				.setDescription(`${ban.user} (\`${ban.user.id}\`) ha sido baneado${entry?.executor ? ` por ${entry.executor}` : ''}.\nMotivo: ${entry?.reason || ban.reason || 'Sin especificar'}`), 'mod');
		},
	},
];
