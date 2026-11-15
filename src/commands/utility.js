const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { embed, Colors } = require('../lib/utils');

const category = 'Utilidad';

module.exports = [
	{
		category,
		data: new SlashCommandBuilder().setName('ayuda').setDescription('Lista de comandos del bot'),
		async execute(interaction) {
			const groups = new Map();
			for (const cmd of interaction.client.commands.values()) {
				if (!groups.has(cmd.category)) groups.set(cmd.category, []);
				groups.get(cmd.category).push(`\`/${cmd.data.name}\` · ${cmd.data.description}`);
			}
			const e = embed(Colors.primary)
				.setTitle('📖 Comandos de Chito')
				.setDescription('Primeros pasos para dejar el servidor en piloto automático:\n1. `/config logs` → canales de registros\n2. `/verificacion configurar` → captcha anti-bots\n3. `/automod nativo` → reglas de Discord que funcionan aunque el bot caiga\n4. `/automod estado` y `/config ver` → revisa todo');
			for (const [name, lines] of groups) e.addFields({ name, value: lines.join('\n').slice(0, 1024) });
			return interaction.reply({ embeds: [e], flags: MessageFlags.Ephemeral });
		},
	},
	{
		category,
		data: new SlashCommandBuilder().setName('ping').setDescription('Latencia del bot'),
		async execute(interaction) {
			return interaction.reply({ embeds: [embed(Colors.info).setDescription(`🏓 Pong · API: **${interaction.client.ws.ping} ms**`)], flags: MessageFlags.Ephemeral });
		},
	},
	{
		category,
		data: new SlashCommandBuilder().setName('servidor').setDescription('Información del servidor'),
		async execute(interaction) {
			const g = interaction.guild;
			return interaction.reply({
				embeds: [embed(Colors.info)
					.setTitle(g.name)
					.setThumbnail(g.iconURL())
					.addFields(
						{ name: 'Propietario', value: `<@${g.ownerId}>`, inline: true },
						{ name: 'Miembros', value: String(g.memberCount), inline: true },
						{ name: 'Creado', value: `<t:${Math.floor(g.createdTimestamp / 1000)}:D>`, inline: true },
						{ name: 'Canales', value: String(g.channels.cache.size), inline: true },
						{ name: 'Roles', value: String(g.roles.cache.size), inline: true },
						{ name: 'Mejoras', value: `${g.premiumSubscriptionCount ?? 0} (nivel ${g.premiumTier})`, inline: true },
					)],
			});
		},
	},
	{
		category,
		data: new SlashCommandBuilder().setName('usuario').setDescription('Información de un usuario')
			.addUserOption((o) => o.setName('usuario').setDescription('Usuario')),
		async execute(interaction) {
			const user = interaction.options.getUser('usuario') ?? interaction.user;
			const member = await interaction.guild.members.fetch(user.id).catch(() => null);
			const e = embed(Colors.info)
				.setTitle(user.tag)
				.setThumbnail(user.displayAvatarURL())
				.addFields(
					{ name: 'ID', value: user.id, inline: true },
					{ name: 'Cuenta creada', value: `<t:${Math.floor(user.createdTimestamp / 1000)}:R>`, inline: true },
				);
			if (member) {
				e.addFields(
					{ name: 'Entró', value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>`, inline: true },
					{ name: 'Roles', value: member.roles.cache.filter((r) => r.id !== interaction.guild.id).map((r) => `${r}`).join(' ').slice(0, 1024) || '—' },
				);
			}
			return interaction.reply({ embeds: [e] });
		},
	},
];
