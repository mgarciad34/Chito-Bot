const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { QueueRepeatMode } = require('discord-player');
const music = require('../modules/music');
const { ok, fail, embed, Colors, parseDuration, truncate } = require('../lib/utils');

const category = 'Música';

/** Envuelve un comando que necesita cola activa (+ rol DJ opcional). */
function queueCommand(data, run, { dj = false } = {}) {
	return {
		category,
		data,
		async execute(interaction) {
			const error = music.checkVoice(interaction) || (dj ? music.checkDJ(interaction) : null);
			if (error) return fail(interaction, error);
			return run(interaction, music.getQueue(interaction.guild.id));
		},
	};
}

module.exports = [
	{
		category,
		data: new SlashCommandBuilder()
			.setName('play')
			.setDescription('Reproduce una canción o lista (nombre, YouTube, Spotify, SoundCloud...)')
			.addStringOption((o) => o.setName('busqueda').setDescription('Nombre o enlace').setRequired(true)),
		execute: (interaction) => music.play(interaction, interaction.options.getString('busqueda')),
	},
	queueCommand(
		new SlashCommandBuilder().setName('skip').setDescription('Salta la canción actual'),
		(i, q) => {
			const title = q.currentTrack.title;
			q.node.skip();
			return ok(i, `⏭️ Saltada: **${truncate(title, 100)}**`);
		},
		{ dj: true },
	),
	queueCommand(
		new SlashCommandBuilder().setName('stop').setDescription('Detiene la música y vacía la cola'),
		(i, q) => {
			q.delete();
			return ok(i, '⏹️ Música detenida y cola vaciada.');
		},
		{ dj: true },
	),
	queueCommand(
		new SlashCommandBuilder().setName('pausa').setDescription('Pausa o reanuda la reproducción'),
		(i, q) => {
			const paused = !q.node.isPaused();
			q.node.setPaused(paused);
			return ok(i, paused ? '⏸️ Pausado.' : '▶️ Reanudado.');
		},
	),
	queueCommand(
		new SlashCommandBuilder().setName('cola').setDescription('Muestra la cola de reproducción')
			.addIntegerOption((o) => o.setName('pagina').setDescription('Página').setMinValue(1)),
		(i, q) => i.reply({ embeds: [music.queueEmbed(q, (i.options.getInteger('pagina') ?? 1) - 1)] }),
	),
	queueCommand(
		new SlashCommandBuilder().setName('sonando').setDescription('Muestra la canción actual'),
		(i, q) => i.reply({ embeds: [music.nowPlayingEmbed(q, q.currentTrack)], components: music.controls(q) }),
	),
	queueCommand(
		new SlashCommandBuilder().setName('volumen').setDescription('Cambia el volumen')
			.addIntegerOption((o) => o.setName('nivel').setDescription('0-150').setRequired(true).setMinValue(0).setMaxValue(150)),
		(i, q) => {
			const level = i.options.getInteger('nivel');
			q.node.setVolume(level);
			return ok(i, `🔊 Volumen: **${level}%**`);
		},
		{ dj: true },
	),
	queueCommand(
		new SlashCommandBuilder().setName('bucle').setDescription('Cambia el modo de repetición')
			.addStringOption((o) => o.setName('modo').setDescription('Modo').setRequired(true).addChoices(
				{ name: 'Desactivado', value: String(QueueRepeatMode.OFF) },
				{ name: 'Canción actual', value: String(QueueRepeatMode.TRACK) },
				{ name: 'Toda la cola', value: String(QueueRepeatMode.QUEUE) },
				{ name: 'Autoplay (canciones similares)', value: String(QueueRepeatMode.AUTOPLAY) },
			)),
		(i, q) => {
			const mode = Number(i.options.getString('modo'));
			q.setRepeatMode(mode);
			return ok(i, `🔁 Bucle: **${music.REPEAT_LABELS[mode]}**`);
		},
		{ dj: true },
	),
	queueCommand(
		new SlashCommandBuilder().setName('mezclar').setDescription('Activa o desactiva el modo aleatorio'),
		(i, q) => ok(i, q.toggleShuffle() ? '🔀 Modo aleatorio activado.' : '🔀 Modo aleatorio desactivado.'),
		{ dj: true },
	),
	queueCommand(
		new SlashCommandBuilder().setName('quitar').setDescription('Quita una canción de la cola')
			.addIntegerOption((o) => o.setName('posicion').setDescription('Posición en /cola').setRequired(true).setMinValue(1)),
		(i, q) => {
			const pos = i.options.getInteger('posicion');
			const track = q.tracks.at(pos - 1);
			if (!track) return fail(i, 'No hay ninguna canción en esa posición.');
			q.node.remove(track);
			return ok(i, `🗑️ Quitada: **${truncate(track.title, 100)}**`);
		},
		{ dj: true },
	),
	queueCommand(
		new SlashCommandBuilder().setName('saltara').setDescription('Salta directamente a una canción de la cola')
			.addIntegerOption((o) => o.setName('posicion').setDescription('Posición en /cola').setRequired(true).setMinValue(1)),
		(i, q) => {
			const pos = i.options.getInteger('posicion');
			const track = q.tracks.at(pos - 1);
			if (!track) return fail(i, 'No hay ninguna canción en esa posición.');
			q.node.skipTo(track);
			return ok(i, `⏩ Saltando a: **${truncate(track.title, 100)}**`);
		},
		{ dj: true },
	),
	queueCommand(
		new SlashCommandBuilder().setName('avanzar').setDescription('Va a un momento concreto de la canción')
			.addStringOption((o) => o.setName('tiempo').setDescription('Ej: 1m30s o 90s').setRequired(true)),
		async (i, q) => {
			const ms = parseDuration(i.options.getString('tiempo'));
			if (ms === null) return fail(i, 'Tiempo no válido. Ej: `1m30s`.');
			if (ms >= q.currentTrack.durationMS) return fail(i, 'Ese tiempo supera la duración de la canción.');
			await i.deferReply();
			await q.node.seek(ms);
			return i.editReply({ embeds: [embed(Colors.music).setDescription(`⏩ Avanzado a **${i.options.getString('tiempo')}**`)] });
		},
		{ dj: true },
	),
	queueCommand(
		new SlashCommandBuilder().setName('limpiarcola').setDescription('Vacía la cola (sin parar la canción actual)'),
		(i, q) => {
			const n = q.tracks.size;
			q.tracks.clear();
			return i.reply({ embeds: [embed(Colors.music).setDescription(`🧹 Cola vaciada (${n} canciones).`)], flags: MessageFlags.Ephemeral });
		},
		{ dj: true },
	),
];
