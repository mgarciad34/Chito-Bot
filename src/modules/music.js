// Reproductor de música basado en discord-player (YouTube, Spotify, SoundCloud, Apple Music...).
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { Player, GuildQueueEvent, QueueRepeatMode } = require('discord-player');
const { DefaultExtractors } = require('@discord-player/extractor');
const db = require('../lib/db');
const { embed, Colors, fail, truncate } = require('../lib/utils');

let player = null;
let youtubeId = null;

const REPEAT_LABELS = {
	[QueueRepeatMode.OFF]: 'Desactivado',
	[QueueRepeatMode.TRACK]: 'Canción',
	[QueueRepeatMode.QUEUE]: 'Cola',
	[QueueRepeatMode.AUTOPLAY]: 'Autoplay',
};

function controls(queue) {
	const paused = queue?.node.isPaused();
	return [new ActionRowBuilder().addComponents(
		new ButtonBuilder().setCustomId('music:pause').setEmoji(paused ? '▶️' : '⏸️').setStyle(ButtonStyle.Secondary),
		new ButtonBuilder().setCustomId('music:skip').setEmoji('⏭️').setStyle(ButtonStyle.Secondary),
		new ButtonBuilder().setCustomId('music:stop').setEmoji('⏹️').setStyle(ButtonStyle.Danger),
		new ButtonBuilder().setCustomId('music:loop').setEmoji('🔁').setStyle(ButtonStyle.Secondary),
		new ButtonBuilder().setCustomId('music:shuffle').setEmoji('🔀').setStyle(ButtonStyle.Secondary),
	)];
}

function nowPlayingEmbed(queue, track) {
	const e = embed(Colors.music)
		.setAuthor({ name: '🎶 Reproduciendo ahora' })
		.setTitle(truncate(track.title, 256))
		.setURL(track.url || null)
		.setThumbnail(track.thumbnail || null)
		.addFields(
			{ name: 'Autor', value: truncate(track.author || 'Desconocido', 100), inline: true },
			{ name: 'Duración', value: track.duration || '—', inline: true },
			{ name: 'Pedida por', value: track.requestedBy ? `${track.requestedBy}` : '—', inline: true },
		)
		.setFooter({ text: `Volumen: ${queue.node.volume}% · Bucle: ${REPEAT_LABELS[queue.repeatMode]} · En cola: ${queue.tracks.size}` });
	const bar = queue.node.createProgressBar({ length: 15 });
	if (bar && queue.currentTrack?.id === track.id) e.setDescription(bar);
	return e;
}

async function init(client) {
	player = new Player(client, { skipFFmpeg: false });

	// Diagnóstico: arrancar con MUSIC_DEBUG=1 para ver cada paso del reproductor
	if (process.env.MUSIC_DEBUG === '1') {
		player.on('debug', (msg) => console.log('[música:debug]', msg));
		player.events.on('debug', (queue, msg) => console.log(`[música:debug:${queue.guild.name}]`, msg));
	}

	// Primero los extractores por defecto (Spotify, SoundCloud, Apple Music...) para que
	// resuelvan sus propios enlaces; YouTube después, que además hace de "puente" para el audio.
	await player.extractors.loadMulti(DefaultExtractors);
	try {
		const { YoutubeExtractor } = require('discord-player-youtubei');
		await player.extractors.register(YoutubeExtractor, {});
		youtubeId = YoutubeExtractor.identifier;
	}
	catch (err) {
		console.warn('[música] No se pudo cargar el extractor de YouTube:', err.message);
	}

	player.events.on(GuildQueueEvent.PlayerStart, async (queue, track) => {
		const channel = queue.metadata?.channel;
		if (!channel) return;
		const old = queue.metadata.nowPlayingMessage;
		if (old) old.delete().catch(() => null);
		queue.metadata.nowPlayingMessage = await channel.send({ embeds: [nowPlayingEmbed(queue, track)], components: controls(queue) }).catch(() => null);
	});

	player.events.on(GuildQueueEvent.EmptyQueue, (queue) => {
		queue.metadata?.channel?.send({ embeds: [embed(Colors.music).setDescription('✅ La cola ha terminado. Usa `/play` para seguir escuchando.')] }).catch(() => null);
	});

	player.events.on(GuildQueueEvent.EmptyChannel, (queue) => {
		queue.metadata?.channel?.send({ embeds: [embed(Colors.music).setDescription('👋 Me he quedado solo en el canal de voz, así que me voy.')] }).catch(() => null);
	});

	player.events.on(GuildQueueEvent.Disconnect, (queue) => {
		queue.metadata?.nowPlayingMessage?.edit({ components: [] }).catch(() => null);
	});

	player.events.on(GuildQueueEvent.PlayerError, (queue, error, track) => {
		console.error('[música] Error de reproducción:', error.message);
		queue.metadata?.channel?.send({ embeds: [embed(Colors.danger).setDescription(`❌ No se pudo reproducir **${truncate(track?.title || 'la canción', 100)}**. Saltando...`)] }).catch(() => null);
	});

	player.events.on(GuildQueueEvent.Error, (queue, error) => {
		console.error('[música] Error en la cola:', error.message);
	});

	console.log(`[música] Reproductor listo (${player.extractors.size} extractores).`);
	return player;
}

function getQueue(guildId) {
	return player?.nodes.get(guildId) ?? null;
}

/** Comprueba que el usuario está en el mismo canal de voz que el bot. */
function checkVoice(interaction, { requireQueue = true } = {}) {
	const voice = interaction.member.voice.channel;
	if (!voice) return 'Tienes que estar en un canal de voz.';
	const botVoice = interaction.guild.members.me.voice.channel;
	if (botVoice && botVoice.id !== voice.id) return `Tienes que estar en mi canal de voz: ${botVoice}.`;
	if (requireQueue && !getQueue(interaction.guild.id)?.currentTrack) return 'No hay nada reproduciéndose ahora mismo.';
	return null;
}

/** Comprueba el rol de DJ para acciones "destructivas" (saltar, parar, volumen...). */
function checkDJ(interaction) {
	const { djRoleId } = db.guild(interaction.guild.id).music;
	if (!djRoleId) return null;
	const member = interaction.member;
	if (member.permissions.has(PermissionFlagsBits.ManageGuild) || member.roles.cache.has(djRoleId)) return null;
	const queue = getQueue(interaction.guild.id);
	// Si el usuario está solo con el bot o pidió la canción actual, se le permite
	const listeners = member.voice.channel?.members.filter((m) => !m.user.bot).size ?? 0;
	if (listeners <= 1 || queue?.currentTrack?.requestedBy?.id === member.id) return null;
	return `Necesitas el rol <@&${djRoleId}> para hacer esto.`;
}

async function play(interaction, query) {
	const error = checkVoice(interaction, { requireQueue: false });
	if (error) return fail(interaction, error);
	const voice = interaction.member.voice.channel;
	const perms = voice.permissionsFor(interaction.guild.members.me);
	if (!perms.has(PermissionFlagsBits.Connect) || !perms.has(PermissionFlagsBits.Speak)) {
		return fail(interaction, 'No tengo permisos para conectarme o hablar en tu canal de voz.');
	}

	await interaction.deferReply();
	const config = db.guild(interaction.guild.id).music;
	try {
		// Los enlaces los resuelve su extractor; el texto libre se busca en YouTube
		const isUrl = /^https?:\/\//i.test(query.trim());
		const { track, searchResult } = await player.play(voice, query, {
			requestedBy: interaction.user,
			searchEngine: isUrl || !youtubeId ? undefined : `ext:${youtubeId}`,
			nodeOptions: {
				metadata: { channel: interaction.channel },
				volume: config.defaultVolume,
				leaveOnEmpty: true,
				leaveOnEmptyCooldown: 60_000,
				leaveOnEnd: true,
				leaveOnEndCooldown: 180_000,
				selfDeaf: false,
				bufferingTimeout: 15_000,
			},
		});
		const e = embed(Colors.music);
		if (searchResult.hasPlaylist()) {
			e.setDescription(`📃 Añadida la lista **${truncate(searchResult.playlist.title, 200)}** (${searchResult.tracks.length} canciones).`);
		}
		else {
			e.setDescription(`➕ Añadida a la cola: **[${truncate(track.title, 200)}](${track.url})** \`${track.duration}\``).setThumbnail(track.thumbnail || null);
		}
		return interaction.editReply({ embeds: [e] });
	}
	catch (err) {
		console.warn('[música] Error en /play:', err.message);
		const notFound = /no results|not found|NoResult/i.test(err.message);
		return interaction.editReply({ embeds: [embed(Colors.danger).setDescription(notFound ? `❌ No he encontrado nada para **${truncate(query, 200)}**.` : `❌ No se pudo reproducir: ${truncate(err.message, 300)}`)] });
	}
}

function queueEmbed(queue, page = 0) {
	const perPage = 10;
	const tracks = queue.tracks.toArray();
	const pages = Math.max(1, Math.ceil(tracks.length / perPage));
	const p = Math.min(Math.max(page, 0), pages - 1);
	const list = tracks.slice(p * perPage, p * perPage + perPage)
		.map((t, i) => `**${p * perPage + i + 1}.** [${truncate(t.title, 70)}](${t.url}) \`${t.duration}\``)
		.join('\n');
	return embed(Colors.music)
		.setTitle('📜 Cola de reproducción')
		.setDescription(`**Sonando:** [${truncate(queue.currentTrack.title, 80)}](${queue.currentTrack.url})\n\n${list || '_No hay más canciones en la cola._'}`)
		.setFooter({ text: `Página ${p + 1}/${pages} · ${tracks.length} canciones · Duración total: ${queue.durationFormatted}` });
}

async function handleButton(interaction) {
	const action = interaction.customId.split(':')[1];
	const error = checkVoice(interaction) || (['skip', 'stop', 'loop', 'shuffle'].includes(action) ? checkDJ(interaction) : null);
	if (error) return fail(interaction, error);
	const queue = getQueue(interaction.guild.id);
	let text;

	switch (action) {
	case 'pause': {
		const paused = !queue.node.isPaused();
		queue.node.setPaused(paused);
		text = paused ? '⏸️ Pausado' : '▶️ Reanudado';
		break;
	}
	case 'skip':
		queue.node.skip();
		text = '⏭️ Canción saltada';
		break;
	case 'stop':
		queue.delete();
		text = '⏹️ Reproducción detenida';
		break;
	case 'loop': {
		const next = { [QueueRepeatMode.OFF]: QueueRepeatMode.TRACK, [QueueRepeatMode.TRACK]: QueueRepeatMode.QUEUE, [QueueRepeatMode.QUEUE]: QueueRepeatMode.AUTOPLAY }[queue.repeatMode] ?? QueueRepeatMode.OFF;
		queue.setRepeatMode(next);
		text = `🔁 Bucle: **${REPEAT_LABELS[next]}**`;
		break;
	}
	case 'shuffle':
		text = queue.toggleShuffle() ? '🔀 Aleatorio activado' : '🔀 Aleatorio desactivado';
		break;
	default:
		return;
	}

	if (action !== 'stop' && action !== 'skip' && queue.currentTrack) {
		await interaction.message.edit({ embeds: [nowPlayingEmbed(queue, queue.currentTrack)], components: controls(queue) }).catch(() => null);
	}
	if (action === 'stop') await interaction.message.edit({ components: [] }).catch(() => null);
	return interaction.reply({ content: `${text} por ${interaction.user}`, flags: action === 'pause' || action === 'loop' || action === 'shuffle' ? MessageFlags.Ephemeral : undefined });
}

module.exports = {
	init, getQueue, checkVoice, checkDJ, play, queueEmbed, nowPlayingEmbed, controls, handleButton, REPEAT_LABELS,
	get player() {
		return player;
	},
};
