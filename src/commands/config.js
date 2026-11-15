const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const db = require('../lib/db');
const { ok, fail, embed, Colors, parseDuration, formatDuration } = require('../lib/utils');

const ch = (id) => (id ? `<#${id}>` : '—');
const role = (id) => (id ? `<@&${id}>` : '—');
const yes = (v) => (v ? '🟢 Sí' : '🔴 No');
const ACTION_NAMES = { timeout: 'Aislar', kick: 'Expulsar', ban: 'Banear' };

function overview(guild) {
	const c = db.guild(guild.id);
	const thresholds = [...c.warns.thresholds].sort((a, b) => a.count - b.count)
		.map((t) => `**${t.count}** → ${ACTION_NAMES[t.action]}${t.durationMs ? ` ${formatDuration(t.durationMs)}` : ''}`)
		.join('\n') || 'Ninguna';
	return embed(Colors.info)
		.setTitle(`⚙️ Configuración de ${guild.name}`)
		.addFields(
			{ name: '📋 Registros', value: `General: ${ch(c.logChannelId)}\nModeración: ${ch(c.modLogChannelId)}`, inline: true },
			{ name: '👋 Bienvenida', value: `Activa: ${yes(c.welcome.enabled)}\nCanal: ${ch(c.welcome.channelId)}\nDespedida: ${yes(c.welcome.leaveEnabled)}\nRoles auto.: ${c.welcome.autoRoleIds.map(role).join(' ') || '—'}`, inline: true },
			{ name: '🔐 Verificación', value: `Activa: ${yes(c.verification.enabled)}\nCanal: ${ch(c.verification.channelId)}\nRol verificado: ${role(c.verification.verifiedRoleId)}\nEdad mínima cuenta: ${c.verification.minAccountAgeDays} días\nExpulsar sin verificar: ${c.verification.kickUnverifiedHours ? `${c.verification.kickUnverifiedHours} h` : 'No'}`, inline: true },
			{ name: '🛡️ Anti-raid', value: `Activo: ${yes(c.antiraid.enabled)}\n${c.antiraid.joinThreshold} entradas / ${c.antiraid.intervalSec}s\nAcción: ${c.antiraid.action === 'kick' ? 'Expulsar' : 'Aislar'} · ${c.antiraid.durationMinutes} min`, inline: true },
			{ name: '⚖️ Sanciones automáticas', value: `${thresholds}\nCaducidad: ${c.warns.expireDays ? `${c.warns.expireDays} días` : 'nunca'}`, inline: true },
			{ name: '🎫 Tickets', value: `Categoría: ${ch(c.tickets.categoryId)}\nSoporte: ${role(c.tickets.supportRoleId)}`, inline: true },
			{ name: '🎵 Música', value: `Rol DJ: ${role(c.music.djRoleId)}\nVolumen: ${c.music.defaultVolume}%`, inline: true },
			{ name: '🤖 AutoMod', value: `Activo: ${yes(c.automod.enabled)} · usa \`/automod estado\``, inline: true },
		);
}

module.exports = {
	category: 'Configuración',
	data: new SlashCommandBuilder()
		.setName('config')
		.setDescription('Configura el bot para este servidor')
		.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
		.addSubcommand((s) => s.setName('ver').setDescription('Muestra toda la configuración'))
		.addSubcommand((s) => s.setName('logs').setDescription('Canales de registro')
			.addChannelOption((o) => o.setName('general').setDescription('Mensajes borrados/editados, entradas/salidas...').addChannelTypes(ChannelType.GuildText))
			.addChannelOption((o) => o.setName('moderacion').setDescription('Sanciones y alertas (si no, se usa el general)').addChannelTypes(ChannelType.GuildText)))
		.addSubcommand((s) => s.setName('bienvenida').setDescription('Mensaje de bienvenida. Variables: {usuario} {nombre} {servidor} {miembros}')
			.addBooleanOption((o) => o.setName('activar').setDescription('Activar').setRequired(true))
			.addChannelOption((o) => o.setName('canal').setDescription('Canal').addChannelTypes(ChannelType.GuildText))
			.addStringOption((o) => o.setName('mensaje').setDescription('Mensaje').setMaxLength(1500)))
		.addSubcommand((s) => s.setName('despedida').setDescription('Mensaje cuando alguien se va (mismo canal que la bienvenida)')
			.addBooleanOption((o) => o.setName('activar').setDescription('Activar').setRequired(true))
			.addStringOption((o) => o.setName('mensaje').setDescription('Mensaje').setMaxLength(1500)))
		.addSubcommand((s) => s.setName('autorol').setDescription('Roles que se dan al entrar (o al verificarse, si la verificación está activa)')
			.addStringOption((o) => o.setName('accion').setDescription('Acción').setRequired(true).addChoices({ name: 'Añadir', value: 'add' }, { name: 'Quitar', value: 'remove' }))
			.addRoleOption((o) => o.setName('rol').setDescription('Rol').setRequired(true)))
		.addSubcommand((s) => s.setName('verificacion').setDescription('Ajustes de la verificación (para crearla usa /verificacion configurar)')
			.addBooleanOption((o) => o.setName('activar').setDescription('Activar/desactivar'))
			.addIntegerOption((o) => o.setName('edad_minima').setDescription('Días mínimos de antigüedad de la cuenta (0 = sin mínimo)').setMinValue(0).setMaxValue(365))
			.addIntegerOption((o) => o.setName('expulsar_horas').setDescription('Expulsar a quien no se verifique en X horas (0 = nunca)').setMinValue(0).setMaxValue(720))
			.addRoleOption((o) => o.setName('rol_verificado').setDescription('Rol extra que se da al verificarse')))
		.addSubcommand((s) => s.setName('antiraid').setDescription('Ajustes del anti-raid automático')
			.addBooleanOption((o) => o.setName('activar').setDescription('Detección automática'))
			.addIntegerOption((o) => o.setName('entradas').setDescription('Nº de entradas que disparan la alarma').setMinValue(3).setMaxValue(100))
			.addIntegerOption((o) => o.setName('segundos').setDescription('En cuántos segundos').setMinValue(5).setMaxValue(300))
			.addStringOption((o) => o.setName('accion').setDescription('Qué hacer con los que entren durante el raid').addChoices({ name: 'Expulsar', value: 'kick' }, { name: 'Aislar', value: 'timeout' }))
			.addIntegerOption((o) => o.setName('minutos').setDescription('Duración del modo raid').setMinValue(1).setMaxValue(1440)))
		.addSubcommand((s) => s.setName('sancion').setDescription('Define qué pasa al llegar a X advertencias')
			.addIntegerOption((o) => o.setName('advertencias').setDescription('Nº de advertencias').setRequired(true).setMinValue(1).setMaxValue(50))
			.addStringOption((o) => o.setName('accion').setDescription('Acción').setRequired(true)
				.addChoices({ name: 'Aislar', value: 'timeout' }, { name: 'Expulsar', value: 'kick' }, { name: 'Banear', value: 'ban' }, { name: 'Eliminar esta regla', value: 'none' }))
			.addStringOption((o) => o.setName('duracion').setDescription('Para aislar/banear: 1h, 1d... (ban vacío = permanente)')))
		.addSubcommand((s) => s.setName('caducidad').setDescription('Días tras los que una advertencia deja de contar')
			.addIntegerOption((o) => o.setName('dias').setDescription('Días (0 = nunca caducan)').setRequired(true).setMinValue(0).setMaxValue(3650)))
		.addSubcommand((s) => s.setName('tickets').setDescription('Ajustes de tickets')
			.addChannelOption((o) => o.setName('categoria').setDescription('Categoría donde crear los tickets').addChannelTypes(ChannelType.GuildCategory))
			.addRoleOption((o) => o.setName('rol_soporte').setDescription('Rol que atiende los tickets')))
		.addSubcommand((s) => s.setName('musica').setDescription('Ajustes de música')
			.addRoleOption((o) => o.setName('rol_dj').setDescription('Rol DJ (necesario para saltar/parar canciones de otros)'))
			.addBooleanOption((o) => o.setName('quitar_dj').setDescription('Quitar el requisito de rol DJ'))
			.addIntegerOption((o) => o.setName('volumen').setDescription('Volumen por defecto').setMinValue(1).setMaxValue(100))),

	async execute(interaction) {
		const sub = interaction.options.getSubcommand();
		const c = db.guild(interaction.guild.id);
		const o = interaction.options;

		switch (sub) {
		case 'ver':
			return interaction.reply({ embeds: [overview(interaction.guild)], flags: MessageFlags.Ephemeral });
		case 'logs':
			if (o.getChannel('general')) c.logChannelId = o.getChannel('general').id;
			if (o.getChannel('moderacion')) c.modLogChannelId = o.getChannel('moderacion').id;
			break;
		case 'bienvenida':
			c.welcome.enabled = o.getBoolean('activar');
			if (o.getChannel('canal')) c.welcome.channelId = o.getChannel('canal').id;
			if (o.getString('mensaje')) c.welcome.message = o.getString('mensaje');
			if (c.welcome.enabled && !c.welcome.channelId) return fail(interaction, 'Indica un canal para la bienvenida.');
			break;
		case 'despedida':
			c.welcome.leaveEnabled = o.getBoolean('activar');
			if (o.getString('mensaje')) c.welcome.leaveMessage = o.getString('mensaje');
			break;
		case 'autorol': {
			const r = o.getRole('rol');
			if (o.getString('accion') === 'add') {
				if (r.position >= interaction.guild.members.me.roles.highest.position || r.managed) {
					return fail(interaction, 'No puedo asignar ese rol (está por encima del mío o lo gestiona una integración).');
				}
				c.welcome.autoRoleIds = [...new Set([...c.welcome.autoRoleIds, r.id])];
			}
			else {
				c.welcome.autoRoleIds = c.welcome.autoRoleIds.filter((id) => id !== r.id);
			}
			break;
		}
		case 'verificacion': {
			const v = c.verification;
			if (o.getBoolean('activar') !== null) {
				if (o.getBoolean('activar') && !v.unverifiedRoleId) return fail(interaction, 'Primero ejecuta `/verificacion configurar`.');
				v.enabled = o.getBoolean('activar');
			}
			if (o.getInteger('edad_minima') !== null) v.minAccountAgeDays = o.getInteger('edad_minima');
			if (o.getInteger('expulsar_horas') !== null) v.kickUnverifiedHours = o.getInteger('expulsar_horas');
			if (o.getRole('rol_verificado')) v.verifiedRoleId = o.getRole('rol_verificado').id;
			break;
		}
		case 'antiraid': {
			const a = c.antiraid;
			if (o.getBoolean('activar') !== null) a.enabled = o.getBoolean('activar');
			if (o.getInteger('entradas')) a.joinThreshold = o.getInteger('entradas');
			if (o.getInteger('segundos')) a.intervalSec = o.getInteger('segundos');
			if (o.getString('accion')) a.action = o.getString('accion');
			if (o.getInteger('minutos')) a.durationMinutes = o.getInteger('minutos');
			break;
		}
		case 'sancion': {
			const count = o.getInteger('advertencias');
			const action = o.getString('accion');
			const durationText = o.getString('duracion');
			const durationMs = durationText ? parseDuration(durationText) : null;
			if (durationText && !durationMs) return fail(interaction, 'Duración no válida.');
			if (action === 'timeout' && !durationMs) return fail(interaction, 'Indica la duración del aislamiento.');
			c.warns.thresholds = c.warns.thresholds.filter((t) => t.count !== count);
			if (action !== 'none') c.warns.thresholds.push({ count, action, ...(durationMs ? { durationMs } : {}) });
			break;
		}
		case 'caducidad':
			c.warns.expireDays = o.getInteger('dias');
			break;
		case 'tickets':
			if (o.getChannel('categoria')) c.tickets.categoryId = o.getChannel('categoria').id;
			if (o.getRole('rol_soporte')) c.tickets.supportRoleId = o.getRole('rol_soporte').id;
			break;
		case 'musica':
			if (o.getRole('rol_dj')) c.music.djRoleId = o.getRole('rol_dj').id;
			if (o.getBoolean('quitar_dj')) c.music.djRoleId = null;
			if (o.getInteger('volumen')) c.music.defaultVolume = o.getInteger('volumen');
			break;
		}
		db.save();
		return ok(interaction, 'Configuración guardada. Usa `/config ver` para revisarla.', true);
	},
};
