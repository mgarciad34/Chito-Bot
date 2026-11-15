const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const db = require('../lib/db');
const verification = require('../modules/verification');
const tickets = require('../modules/tickets');
const selfroles = require('../modules/selfroles');
const { ok, fail, embed, Colors } = require('../lib/utils');

const category = 'Configuración';

module.exports = [
	{
		category,
		data: new SlashCommandBuilder()
			.setName('verificacion')
			.setDescription('Sistema de verificación anti-bots para nuevos miembros')
			.setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
			.addSubcommand((s) => s.setName('configurar').setDescription('Crea el rol, el canal y oculta el servidor a los no verificados (automático)')
				.addChannelOption((o) => o.setName('canal').setDescription('Canal de verificación existente (si no, se crea uno)').addChannelTypes(ChannelType.GuildText))
				.addRoleOption((o) => o.setName('rol_verificado').setDescription('Rol extra que se da al verificarse (opcional)'))
				.addIntegerOption((o) => o.setName('edad_minima').setDescription('Días mínimos de antigüedad de la cuenta').setMinValue(0).setMaxValue(365))
				.addIntegerOption((o) => o.setName('expulsar_horas').setDescription('Expulsar si no se verifica en X horas (0 = nunca)').setMinValue(0).setMaxValue(720)))
			.addSubcommand((s) => s.setName('panel').setDescription('Vuelve a publicar el panel de verificación en este canal'))
			.addSubcommand((s) => s.setName('manual').setDescription('Verifica manualmente a un usuario')
				.addUserOption((o) => o.setName('usuario').setDescription('Usuario').setRequired(true))),
		async execute(interaction) {
			const sub = interaction.options.getSubcommand();
			if (sub === 'configurar') {
				const missing = interaction.guild.members.me.permissions.missing(verification.requiredPermissions);
				if (missing.length) return fail(interaction, `Me faltan permisos: ${missing.join(', ')}`);
				await interaction.deferReply({ flags: MessageFlags.Ephemeral });
				const result = await verification.setup(interaction.guild, {
					channel: interaction.options.getChannel('canal'),
					verifiedRole: interaction.options.getRole('rol_verificado'),
					minAccountAgeDays: interaction.options.getInteger('edad_minima'),
					kickUnverifiedHours: interaction.options.getInteger('expulsar_horas'),
				});
				return interaction.editReply({
					embeds: [embed(Colors.success).setTitle('🔐 Verificación configurada').setDescription([
						`• Rol de no verificados: ${result.unverified}`,
						`• Canal de verificación: ${result.verifyChannel}`,
						`• Canales ocultos a no verificados: **${result.hidden}**`,
						'',
						'Los **nuevos** miembros recibirán el rol "Sin verificar" y solo verán el canal de verificación hasta completar el captcha. Los miembros actuales no se ven afectados.',
						'',
						'💡 Asegúrate de que mi rol esté **por encima** de "Sin verificar" y de los roles automáticos.',
					].join('\n'))],
				});
			}
			if (sub === 'panel') {
				if (!db.guild(interaction.guild.id).verification.enabled) return fail(interaction, 'Primero ejecuta `/verificacion configurar`.');
				await interaction.channel.send(verification.panelPayload(interaction.guild));
				return ok(interaction, 'Panel publicado.', true);
			}
			const member = await interaction.guild.members.fetch(interaction.options.getUser('usuario').id).catch(() => null);
			if (!member) return fail(interaction, 'Ese usuario no está en el servidor.');
			await verification.completeVerification(member);
			return ok(interaction, `${member} ha sido verificado manualmente.`, true);
		},
	},
	{
		category,
		data: new SlashCommandBuilder()
			.setName('tickets')
			.setDescription('Sistema de tickets de soporte')
			.addSubcommand((s) => s.setName('panel').setDescription('Publica el panel para abrir tickets en este canal')
				.addStringOption((o) => o.setName('titulo').setDescription('Título del panel'))
				.addStringOption((o) => o.setName('descripcion').setDescription('Texto del panel')))
			.addSubcommand((s) => s.setName('cerrar').setDescription('Cierra el ticket actual'))
			.addSubcommand((s) => s.setName('añadir').setDescription('Añade a un usuario al ticket actual')
				.addUserOption((o) => o.setName('usuario').setDescription('Usuario').setRequired(true))),
		async execute(interaction) {
			const sub = interaction.options.getSubcommand();
			if (sub === 'panel') {
				if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) return fail(interaction, 'Necesitas el permiso Gestionar servidor.');
				await interaction.channel.send(tickets.panelPayload(interaction.options.getString('titulo'), interaction.options.getString('descripcion')));
				return ok(interaction, 'Panel de tickets publicado. Configura el rol de soporte con `/config tickets`.', true);
			}
			if (sub === 'cerrar') return tickets.close(interaction);
			if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages)) return fail(interaction, 'Solo el staff puede añadir usuarios.');
			return tickets.addUser(interaction, interaction.options.getUser('usuario'));
		},
	},
	{
		category,
		data: new SlashCommandBuilder()
			.setName('panelroles')
			.setDescription('Publica un panel de roles autoasignables con botones')
			.setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
			.addRoleOption((o) => o.setName('rol1').setDescription('Rol').setRequired(true))
			.addRoleOption((o) => o.setName('rol2').setDescription('Rol'))
			.addRoleOption((o) => o.setName('rol3').setDescription('Rol'))
			.addRoleOption((o) => o.setName('rol4').setDescription('Rol'))
			.addRoleOption((o) => o.setName('rol5').setDescription('Rol'))
			.addRoleOption((o) => o.setName('rol6').setDescription('Rol'))
			.addRoleOption((o) => o.setName('rol7').setDescription('Rol'))
			.addRoleOption((o) => o.setName('rol8').setDescription('Rol'))
			.addRoleOption((o) => o.setName('rol9').setDescription('Rol'))
			.addRoleOption((o) => o.setName('rol10').setDescription('Rol'))
			.addStringOption((o) => o.setName('titulo').setDescription('Título'))
			.addStringOption((o) => o.setName('descripcion').setDescription('Descripción')),
		async execute(interaction) {
			const roles = [];
			for (let i = 1; i <= 10; i++) {
				const r = interaction.options.getRole(`rol${i}`);
				if (r && !roles.some((x) => x.id === r.id)) roles.push(r);
			}
			const top = interaction.guild.members.me.roles.highest.position;
			const dangerous = PermissionFlagsBits.Administrator | PermissionFlagsBits.ManageGuild | PermissionFlagsBits.ManageRoles | PermissionFlagsBits.BanMembers | PermissionFlagsBits.KickMembers;
			const invalid = roles.filter((r) => r.position >= top || r.managed || r.id === interaction.guild.id || (r.permissions.bitfield & dangerous) !== 0n);
			if (invalid.length) return fail(interaction, `No puedo usar estos roles (por encima del mío, gestionados o con permisos de staff): ${invalid.join(', ')}`);
			await interaction.channel.send(selfroles.panelPayload(interaction.options.getString('titulo'), interaction.options.getString('descripcion'), roles));
			return ok(interaction, 'Panel de roles publicado.', true);
		},
	},
];
