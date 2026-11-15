const {
	SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags,
	AutoModerationRuleEventType, AutoModerationRuleTriggerType, AutoModerationActionType, AutoModerationRuleKeywordPresetType,
} = require('discord.js');
const db = require('../lib/db');
const antiraid = require('../modules/antiraid');
const { ok, fail, embed, Colors } = require('../lib/utils');
const { sendLog } = require('../lib/modlog');

const category = 'Seguridad';

const FILTERS = {
	antiSpam: 'Anti-spam',
	antiDuplicates: 'Mensajes repetidos',
	antiInvites: 'Invitaciones de Discord',
	antiLinks: 'Enlaces (excepto dominios permitidos)',
	antiCaps: 'Exceso de mayúsculas',
};

function onOff(v) {
	return v ? '🟢' : '🔴';
}

async function setupNativeAutomod(interaction) {
	const { guild } = interaction;
	await interaction.deferReply({ flags: MessageFlags.Ephemeral });
	const existing = await guild.autoModerationRules.fetch();
	const has = (type) => existing.some((r) => r.triggerType === type);
	const logChannelId = db.guild(guild.id).modLogChannelId || db.guild(guild.id).logChannelId;
	const alert = logChannelId ? [{ type: AutoModerationActionType.SendAlertMessage, metadata: { channel: logChannelId } }] : [];
	const created = [];

	const rules = [
		{
			type: AutoModerationRuleTriggerType.KeywordPreset,
			name: 'Chito · Lenguaje ofensivo',
			triggerMetadata: { presets: [AutoModerationRuleKeywordPresetType.Profanity, AutoModerationRuleKeywordPresetType.SexualContent, AutoModerationRuleKeywordPresetType.Slurs] },
			actions: [{ type: AutoModerationActionType.BlockMessage, metadata: { customMessage: 'Tu mensaje contiene lenguaje no permitido en este servidor.' } }, ...alert],
		},
		{
			type: AutoModerationRuleTriggerType.MentionSpam,
			name: 'Chito · Spam de menciones',
			triggerMetadata: { mentionTotalLimit: 6, mentionRaidProtectionEnabled: true },
			actions: [{ type: AutoModerationActionType.BlockMessage }, { type: AutoModerationActionType.Timeout, metadata: { durationSeconds: 1800 } }, ...alert],
		},
		{
			type: AutoModerationRuleTriggerType.Spam,
			name: 'Chito · Spam sospechoso',
			triggerMetadata: {},
			actions: [{ type: AutoModerationActionType.BlockMessage }, ...alert],
		},
	];

	const errors = [];
	for (const rule of rules) {
		if (has(rule.type)) continue;
		try {
			await guild.autoModerationRules.create({
				name: rule.name,
				eventType: AutoModerationRuleEventType.MessageSend,
				triggerType: rule.type,
				triggerMetadata: rule.triggerMetadata,
				actions: rule.actions,
				enabled: true,
				reason: `Configurado por ${interaction.user.tag}`,
			});
			created.push(rule.name);
		}
		catch (err) {
			errors.push(`${rule.name}: ${err.message}`);
		}
	}
	let text = created.length ? `✅ Reglas creadas:\n${created.map((c) => `• ${c}`).join('\n')}` : 'ℹ️ El servidor ya tenía todas las reglas nativas.';
	if (errors.length) text += `\n\n⚠️ Errores:\n${errors.join('\n')}`;
	text += '\n\nEstas reglas las aplica el propio Discord, así que funcionan **aunque el bot esté apagado**.';
	return interaction.editReply({ embeds: [embed(Colors.success).setDescription(text)] });
}

function statusEmbed(guild) {
	const c = db.guild(guild.id).automod;
	return embed(Colors.info)
		.setTitle('🤖 Estado del AutoMod')
		.setDescription(`${onOff(c.enabled)} **AutoMod ${c.enabled ? 'activado' : 'desactivado'}**`)
		.addFields(
			{ name: 'Filtros', value: Object.entries(FILTERS).map(([k, label]) => `${onOff(c[k])} ${label}`).join('\n') },
			{ name: 'Límites', value: `Spam: **${c.spamMaxMessages}** mensajes / **${c.spamIntervalSec}s**\nMenciones máx.: **${c.maxMentions || 'sin límite'}**\nMayúsculas: **${c.capsPercent}%**`, inline: true },
			{ name: 'Palabras prohibidas', value: `${c.badWords.length} palabras`, inline: true },
			{ name: 'Dominios permitidos', value: c.allowedDomains.join(', ').slice(0, 1000) || '—' },
			{ name: 'Exentos', value: [...c.exemptRoleIds.map((id) => `<@&${id}>`), ...c.exemptChannelIds.map((id) => `<#${id}>`)].join(' ') || 'Solo el staff (permiso Gestionar mensajes)' },
		);
}

module.exports = [
	{
		category,
		data: new SlashCommandBuilder()
			.setName('automod')
			.setDescription('Configura la moderación automática')
			.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
			.addSubcommand((s) => s.setName('estado').setDescription('Muestra la configuración actual'))
			.addSubcommand((s) => s.setName('activar').setDescription('Activa o desactiva el AutoMod por completo')
				.addBooleanOption((o) => o.setName('activo').setDescription('Activado').setRequired(true)))
			.addSubcommand((s) => s.setName('filtro').setDescription('Activa o desactiva un filtro concreto')
				.addStringOption((o) => o.setName('filtro').setDescription('Filtro').setRequired(true)
					.addChoices(...Object.entries(FILTERS).map(([value, name]) => ({ name, value }))))
				.addBooleanOption((o) => o.setName('activo').setDescription('Activado').setRequired(true)))
			.addSubcommand((s) => s.setName('limites').setDescription('Ajusta los límites de detección')
				.addIntegerOption((o) => o.setName('spam_mensajes').setDescription('Mensajes para considerar spam').setMinValue(3).setMaxValue(30))
				.addIntegerOption((o) => o.setName('spam_segundos').setDescription('Ventana de tiempo en segundos').setMinValue(2).setMaxValue(60))
				.addIntegerOption((o) => o.setName('menciones').setDescription('Menciones máximas por mensaje (0 = sin límite)').setMinValue(0).setMaxValue(50))
				.addIntegerOption((o) => o.setName('mayusculas').setDescription('% de mayúsculas permitido').setMinValue(50).setMaxValue(100)))
			.addSubcommand((s) => s.setName('palabra').setDescription('Gestiona las palabras prohibidas (usa * al final para prefijos)')
				.addStringOption((o) => o.setName('accion').setDescription('Acción').setRequired(true)
					.addChoices({ name: 'Añadir', value: 'add' }, { name: 'Quitar', value: 'remove' }, { name: 'Ver lista', value: 'list' }))
				.addStringOption((o) => o.setName('palabras').setDescription('Una o varias palabras separadas por comas')))
			.addSubcommand((s) => s.setName('dominio').setDescription('Gestiona los dominios permitidos cuando el filtro de enlaces está activo')
				.addStringOption((o) => o.setName('accion').setDescription('Acción').setRequired(true)
					.addChoices({ name: 'Añadir', value: 'add' }, { name: 'Quitar', value: 'remove' }))
				.addStringOption((o) => o.setName('dominio').setDescription('Ej: twitter.com').setRequired(true)))
			.addSubcommand((s) => s.setName('exento').setDescription('Roles o canales que el AutoMod ignora')
				.addStringOption((o) => o.setName('accion').setDescription('Acción').setRequired(true)
					.addChoices({ name: 'Añadir', value: 'add' }, { name: 'Quitar', value: 'remove' }))
				.addRoleOption((o) => o.setName('rol').setDescription('Rol'))
				.addChannelOption((o) => o.setName('canal').setDescription('Canal o categoría')))
			.addSubcommand((s) => s.setName('nativo').setDescription('Crea las reglas de AutoMod nativas de Discord (funcionan aunque el bot caiga)')),
		async execute(interaction) {
			const sub = interaction.options.getSubcommand();
			const config = db.guild(interaction.guild.id);
			const c = config.automod;

			switch (sub) {
			case 'estado':
				return interaction.reply({ embeds: [statusEmbed(interaction.guild)], flags: MessageFlags.Ephemeral });
			case 'activar':
				c.enabled = interaction.options.getBoolean('activo');
				break;
			case 'filtro':
				c[interaction.options.getString('filtro')] = interaction.options.getBoolean('activo');
				break;
			case 'limites': {
				const map = { spam_mensajes: 'spamMaxMessages', spam_segundos: 'spamIntervalSec', menciones: 'maxMentions', mayusculas: 'capsPercent' };
				for (const [opt, key] of Object.entries(map)) {
					const value = interaction.options.getInteger(opt);
					if (value !== null) c[key] = value;
				}
				break;
			}
			case 'palabra': {
				const action = interaction.options.getString('accion');
				if (action === 'list') {
					const list = c.badWords.length ? c.badWords.map((w) => `||${w}||`).join(', ') : '_Ninguna_';
					return interaction.reply({ embeds: [embed(Colors.info).setTitle('Palabras prohibidas').setDescription(list.slice(0, 4000))], flags: MessageFlags.Ephemeral });
				}
				const words = (interaction.options.getString('palabras') || '').split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
				if (!words.length) return fail(interaction, 'Indica al menos una palabra.');
				if (action === 'add') c.badWords = [...new Set([...c.badWords, ...words])];
				else c.badWords = c.badWords.filter((w) => !words.includes(w));
				db.save();
				return ok(interaction, `${action === 'add' ? 'Añadidas' : 'Quitadas'} **${words.length}** palabras. Total: **${c.badWords.length}**.`, true);
			}
			case 'dominio': {
				const domain = interaction.options.getString('dominio').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
				if (interaction.options.getString('accion') === 'add') c.allowedDomains = [...new Set([...c.allowedDomains, domain])];
				else c.allowedDomains = c.allowedDomains.filter((d) => d !== domain);
				break;
			}
			case 'exento': {
				const add = interaction.options.getString('accion') === 'add';
				const role = interaction.options.getRole('rol');
				const channel = interaction.options.getChannel('canal');
				if (!role && !channel) return fail(interaction, 'Indica un rol o un canal.');
				const update = (list, id) => (add ? [...new Set([...list, id])] : list.filter((x) => x !== id));
				if (role) c.exemptRoleIds = update(c.exemptRoleIds, role.id);
				if (channel) c.exemptChannelIds = update(c.exemptChannelIds, channel.id);
				break;
			}
			case 'nativo':
				return setupNativeAutomod(interaction);
			}
			db.save();
			return interaction.reply({ content: '✅ Configuración actualizada.', embeds: [statusEmbed(interaction.guild)], flags: MessageFlags.Ephemeral });
		},
	},
	{
		category,
		data: new SlashCommandBuilder()
			.setName('antiraid')
			.setDescription('Controla el modo anti-raid')
			.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
			.addSubcommand((s) => s.setName('activar').setDescription('Activa manualmente el modo anti-raid')
				.addIntegerOption((o) => o.setName('minutos').setDescription('Duración en minutos').setMinValue(1).setMaxValue(1440)))
			.addSubcommand((s) => s.setName('desactivar').setDescription('Desactiva el modo anti-raid'))
			.addSubcommand((s) => s.setName('estado').setDescription('Muestra el estado del anti-raid')),
		async execute(interaction) {
			const sub = interaction.options.getSubcommand();
			const config = db.guild(interaction.guild.id).antiraid;
			if (sub === 'activar') {
				const minutes = interaction.options.getInteger('minutos');
				if (minutes) config.durationMinutes = minutes;
				await antiraid.activate(interaction.guild, `Activado manualmente por ${interaction.user}.`);
				return ok(interaction, `Modo anti-raid activado durante **${config.durationMinutes} minutos**.`);
			}
			if (sub === 'desactivar') {
				if (!antiraid.isActive(interaction.guild.id)) return fail(interaction, 'El modo anti-raid no está activo.');
				await antiraid.deactivate(interaction.guild, true);
				return ok(interaction, 'Modo anti-raid desactivado.');
			}
			const active = antiraid.isActive(interaction.guild.id);
			return interaction.reply({
				embeds: [embed(active ? Colors.danger : Colors.info)
					.setTitle('🛡️ Anti-raid')
					.setDescription([
						`Detección automática: ${onOff(config.enabled)}`,
						`Umbral: **${config.joinThreshold}** entradas en **${config.intervalSec}s**`,
						`Acción durante el raid: **${config.action === 'kick' ? 'expulsar' : 'aislar'}** nuevos miembros`,
						`Duración: **${config.durationMinutes} min**`,
						active ? `\n🚨 **ACTIVO** hasta <t:${Math.floor(config.activeUntil / 1000)}:t>` : '\nEstado: inactivo',
					].join('\n'))],
				flags: MessageFlags.Ephemeral,
			});
		},
	},
	{
		category,
		data: new SlashCommandBuilder()
			.setName('cierre')
			.setDescription('Bloquea (o desbloquea) TODOS los canales de texto del servidor')
			.setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
			.addBooleanOption((o) => o.setName('activar').setDescription('true = bloquear todo, false = restaurar').setRequired(true))
			.addStringOption((o) => o.setName('motivo').setDescription('Motivo que se mostrará')),
		async execute(interaction) {
			const { guild } = interaction;
			const enable = interaction.options.getBoolean('activar');
			const reason = interaction.options.getString('motivo') || 'Cierre temporal del servidor';
			const lock = db.guild(guild.id).lockdown;
			const everyone = guild.roles.everyone.id;
			await interaction.deferReply({ flags: MessageFlags.Ephemeral });

			if (enable) {
				if (lock.active) return interaction.editReply('❌ El servidor ya está cerrado.');
				const changed = [];
				for (const channel of guild.channels.cache.values()) {
					if (![ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum].includes(channel.type)) continue;
					const current = channel.permissionOverwrites.cache.get(everyone);
					if (current?.deny.has(PermissionFlagsBits.SendMessages)) continue;
					const done = await channel.permissionOverwrites.edit(everyone, { SendMessages: false, SendMessagesInThreads: false, CreatePublicThreads: false }, { reason }).then(() => true).catch(() => false);
					if (done) changed.push(channel.id);
				}
				Object.assign(lock, { active: true, channelIds: changed });
				db.save();
				await sendLog(guild, embed(Colors.danger).setTitle('🔒 Servidor cerrado').setDescription(`${interaction.user} ha bloqueado **${changed.length}** canales.\nMotivo: ${reason}`), 'mod');
				return interaction.editReply(`🔒 Servidor cerrado: **${changed.length}** canales bloqueados.`);
			}

			if (!lock.active) return interaction.editReply('❌ El servidor no está cerrado.');
			let restored = 0;
			for (const id of lock.channelIds) {
				const channel = guild.channels.cache.get(id);
				if (!channel) continue;
				const done = await channel.permissionOverwrites.edit(everyone, { SendMessages: null, SendMessagesInThreads: null, CreatePublicThreads: null }, { reason: 'Fin del cierre' }).then(() => true).catch(() => false);
				if (done) restored++;
			}
			Object.assign(lock, { active: false, channelIds: [] });
			db.save();
			await sendLog(guild, embed(Colors.success).setTitle('🔓 Servidor reabierto').setDescription(`${interaction.user} ha restaurado **${restored}** canales.`), 'mod');
			return interaction.editReply(`🔓 Servidor reabierto: **${restored}** canales restaurados.`);
		},
	},
];
