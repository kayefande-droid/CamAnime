import 'dart:convert';

import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Backend is the CamAnime website itself — always on, no manual linking.
///   flutter build apk --release --dart-define=CAMANIME_API=https://your-host
const String apiHost = String.fromEnvironment(
  'CAMANIME_API',
  defaultValue: 'https://camanjme.camanime.workers.dev',
);

/// Every host that serves the same CamAnime API. The app asks the primary
/// first, then each fallback, and merges the servers each one resolves so a
/// single host being down never stops playback.
const List<String> apiHostFallbacks = [
  'https://camanjme.camanime.workers.dev',
];

/// Global navigator key used by background-triggered actions (notification taps,
/// scheduled updates) to show dialogs and snacks even when no build context is
/// directly available.
final GlobalKey<NavigatorState> appNavigatorKey = GlobalKey<NavigatorState>();

/// One subtitle track a provider publishes for an episode.
///
/// Providers label tracks loosely ("English", "eng", "en-US"), so [isEnglish]
/// normalises the language instead of matching raw labels.
class SubtitleTrack {
  final String url;
  final String lang;
  final bool isDefault;

  const SubtitleTrack({
    required this.url,
    this.lang = 'English',
    this.isDefault = false,
  });

  bool get isEnglish {
    final l = lang.trim().toLowerCase();
    if (l.isEmpty) return false;
    if (l.contains('english')) return true;
    final code = l.split(RegExp(r'[-_ ]')).first;
    return code == 'en' || code == 'eng';
  }
}

/// The track to burn into the video: English when published, otherwise the
/// provider's default, otherwise the only track it sent.
SubtitleTrack? englishSubtitleTrack(List<SubtitleTrack> tracks) {
  if (tracks.isEmpty) return null;
  for (final track in tracks) {
    if (track.isEnglish) return track;
  }
  for (final track in tracks) {
    if (track.isDefault) return track;
  }
  return tracks.first;
}

/// Subtitle tracks carried by one raw server entry in an episode bundle.
List<SubtitleTrack> subtitleTracksFromServer(
  Map raw,
  String Function(String) absolute,
) {
  final out = <SubtitleTrack>[];
  final seen = <String>{};
  final list = (raw['subtitles'] as List?) ?? const [];
  for (final entry in list) {
    if (entry is! Map) continue;
    final url = (entry['url'] ?? '').toString();
    if (url.isEmpty) continue;
    final full = absolute(url);
    if (!seen.add(full)) continue;
    out.add(SubtitleTrack(
      url: full,
      lang: (entry['lang'] ?? 'English').toString(),
      isDefault: entry['default'] == true,
    ));
  }
  return out;
}

/// One playable episode, carrying enough context for resume and back-to-back
/// playback without leaking UI state through globals.
///
/// [mirrors] holds the other servers the backend resolved for the same
/// episode; the player falls back to them in order when a source fails.
class EpisodeSource {
  final String url;
  final String label;
  final String animeId;
  final int? episode;
  final List<String> mirrors;
  final String animeTitle;
  final String image;

  /// Pixel height advertised by the provider (0 when it does not say).
  final int height;

  /// Subtitle tracks this server publishes (already absolute URLs).
  final List<SubtitleTrack> subtitles;

  const EpisodeSource({
    required this.url,
    required this.label,
    this.animeId = '',
    this.episode,
    this.mirrors = const [],
    this.animeTitle = '',
    this.image = '',
    this.height = 0,
    this.subtitles = const [],
  });

  String get qualityLabel => height > 0 ? '${height}p' : 'Source';

  EpisodeSource copyWith({
    String? url,
    List<String>? mirrors,
    List<SubtitleTrack>? subtitles,
  }) =>
      EpisodeSource(
        url: url ?? this.url,
        label: label,
        animeId: animeId,
        episode: episode,
        mirrors: mirrors ?? this.mirrors,
        animeTitle: animeTitle,
        image: image,
        height: height,
        subtitles: subtitles ?? this.subtitles,
      );
}

/// Streaming quality preferences offered in Settings and the player.
const List<String> kStreamQualities = ['auto', '360', '480', '720', '1080'];

String streamQualityLabel(String preference) {
  final h = int.tryParse(preference);
  if (h != null) return 'Up to ${h}p when published';
  return 'Auto (source quality)';
}

/// Builds the playable server list for one episode from an episode bundle.
///
/// Ordering is what makes playback feel fast: the preferred audio first, then
/// the best source inside the user's quality cap, so a 720p cap never starts a
/// The English subtitle track published anywhere in this episode's bundle.
///
/// A download needs one concrete file, so servers are scanned in order and the
/// first English track wins. When a provider labels its only track without a
/// language, that track is used instead so the saved episode still shows
/// English text rather than no subtitles at all.
String englishSubtitleUrlFromBundle(
  Map bundle,
  String Function(String) absolute,
) {
  String? fallback;
  for (final raw in (bundle['servers'] as List?) ?? const []) {
    if (raw is! Map) continue;
    final tracks = subtitleTracksFromServer(raw, absolute);
    for (final track in tracks) {
      if (track.url.trim().isEmpty) continue;
      if (track.isEnglish) return track.url;
      fallback ??= track.url;
    }
  }
  return fallback ?? '';
}

/// 1080p stream by accident and never drops below 480p when a 480p exists.
List<EpisodeSource> episodeSourcesFromBundle(
  Map bundle, {
  required String animeId,
  required int episode,
  required String animeTitle,
  required String image,
  required String preferredAudio,
  required String Function(String) absolute,
  String qualityPreference = 'auto',
  bool strictAudio = false,
}) {
  final servers = (bundle['servers'] as List?) ?? const [];
  final sources = <EpisodeSource>[];
  final seen = <String>{};
  for (final raw in servers) {
    if (raw is! Map) continue;
    final mode = (raw['playback_mode'] ?? '').toString();
    if (mode != 'mp4' && mode != 'hls') continue;
    // A DUB switch must never quietly play the SUB file: when the caller asks
    // for one specific track, servers carrying the other track are dropped.
    if (strictAudio &&
        (raw['audio'] ?? '').toString() != preferredAudio) {
      continue;
    }
    final path = (raw['stream_url'] ?? '').toString();
    if (path.isEmpty) continue;
    final url = absolute(path);
    if (!seen.add(url)) continue;
    final height = downloadHeight((raw['quality'] ?? '').toString());
    final name = (raw['name'] ?? 'Server').toString();
    sources.add(EpisodeSource(
      url: url,
      label: '$name${height > 0 ? ' · ${height}p' : ''}',
      animeId: animeId,
      episode: episode,
      animeTitle: animeTitle,
      image: image,
      height: height,
      subtitles: subtitleTracksFromServer(raw, absolute),
    ));
  }

  final cap = int.tryParse(qualityPreference) ?? 0;
  int audioRank(EpisodeSource s) =>
      ((bundle['servers'] as List?) ?? const []).any((raw) =>
              raw is Map &&
              (raw['stream_url'] ?? '').toString().isNotEmpty &&
              (raw['audio'] ?? '').toString() == preferredAudio &&
              absolute((raw['stream_url'] ?? '').toString()) == s.url)
          ? 0
          : 1;
  int qualityRank(EpisodeSource s) {
    if (cap <= 0 || s.height <= 0) return s.height > 0 ? 1 : 2;
    if (s.height <= cap) return 0;
    return 2;
  }

  sources.sort((a, b) {
    final audio = audioRank(a).compareTo(audioRank(b));
    if (audio != 0) return audio;
    final q = qualityRank(a).compareTo(qualityRank(b));
    if (q != 0) return q;
    if (cap > 0 && a.height <= cap && b.height <= cap) {
      return b.height.compareTo(a.height);
    }
    if (cap > 0 && a.height > cap && b.height > cap) {
      return a.height.compareTo(b.height);
    }
    return b.height.compareTo(a.height);
  });
  return sources;
}

/// One provider embed page the backend resolved for an episode.
///
/// Embeds cannot play in the native player, but they are still real servers.
/// The detail screen offers every one of them when no direct MP4/HLS source
/// exists, instead of silently using the first and hiding the backups.
class ProviderEmbed {
  final String name;
  final String url;

  /// True when the backend could not confirm this provider carries the
  /// episode. It is still worth offering, but not as a "working server".
  final bool unverified;

  const ProviderEmbed(
      {required this.name, required this.url, this.unverified = false});
}

/// Every embed page in an episode bundle, in the backend's server order.
List<ProviderEmbed> providerEmbedsFromBundle(Map bundle) {
  final out = <ProviderEmbed>[];
  final seen = <String>{};
  for (final raw in (bundle['servers'] as List?) ?? const []) {
    if (raw is! Map) continue;
    if ((raw['playback_mode'] ?? '').toString() != 'iframe') continue;
    final url = (raw['embed_url'] ?? raw['stream_url'] ?? '').toString();
    if (!url.startsWith('http') || !seen.add(url)) continue;
    final name =
        (raw['name'] ?? raw['provider'] ?? 'Provider player').toString();
    out.add(ProviderEmbed(
        name: name, url: url, unverified: raw['unverified'] == true));
  }
  return out;
}

/// One downloadable file the backend resolved for an episode.
///
/// Only direct video files are listed: HLS playlists and provider landing
/// pages cannot be saved by the downloader, so they are filtered out instead
/// of producing a broken offline entry.
class DownloadOption {
  final String label;
  final String audio;
  final String url;
  final int height;

  const DownloadOption({
    required this.label,
    required this.audio,
    required this.url,
    required this.height,
  });

  bool get isHd => height >= 1080;

  String get qualityLabel => height > 0 ? '${height}p' : 'Source file';
}

/// True when the URL points at an HLS playlist rather than a media file.
///
/// Only the path decides: a stitched download such as
/// `/api/download/hls?url=...master.m3u8` is a real file despite the query.
bool isPlaylistUrl(String url) {
  final uri = Uri.tryParse(url);
  if (uri == null) return false;
  final path = uri.path.toLowerCase();
  // The stitcher returns one media file, so its embedded playlist is fine.
  if (path.endsWith('/download/hls')) {
    return false;
  }
  if (path.endsWith('.m3u8') ||
      path.endsWith('.m3u') ||
      path.contains('mpegurl')) {
    return true;
  }
  // Older bundles wrap a playlist in the generic download proxy.
  final inner = uri.queryParameters['url'];
  if (inner != null) {
    final innerPath = Uri.tryParse(inner)?.path.toLowerCase() ?? '';
    if (innerPath.endsWith('.m3u8') || innerPath.endsWith('.m3u')) return true;
  }
  return false;
}

/// Extracts a pixel height (e.g. 720) from labels such as "720p MP4".
int downloadHeight(String raw) {
  final match = RegExp(r'(\d{3,4})\s*p', caseSensitive: false).firstMatch(raw);
  return match == null ? 0 : int.parse(match.group(1)!);
}

/// Direct, in-app downloadable files for an episode, preferred audio first
/// and smallest first. [absolute] turns backend paths into full URLs.
List<DownloadOption> downloadOptions(
  Map bundle, {
  required String preferredAudio,
  required String Function(String) absolute,
}) {
  final options = <DownloadOption>[];
  final seen = <String>{};

  void add(String label, Object? audio, String url, int height) {
    if (url.isEmpty) return;
    // A playlist itself is not worth saving; a stitched HLS file is.
    if (isPlaylistUrl(url)) return;
    final full = absolute(url);
    if (!seen.add(full)) return;
    final dub = (audio ?? '').toString().toLowerCase() == 'dub';
    options.add(DownloadOption(
      label: label,
      audio: dub ? 'dub' : 'sub',
      url: full,
      height: height,
    ));
  }

  for (final raw in (bundle['downloads'] as List?) ?? const []) {
    if (raw is! Map) continue;
    final url = (raw['url'] ?? '').toString();
    // `direct: false` entries are provider pages (Kiwi/Pahe), not files.
    if (raw['direct'] == false || isPlaylistUrl(url)) continue;
    final quality = (raw['quality'] ?? '').toString();
    final label = (raw['label'] ?? 'Episode file').toString();
    add(quality.isEmpty ? label : '$label · $quality', raw['audio'], url,
        downloadHeight(quality));
  }

  for (final raw in (bundle['servers'] as List?) ?? const []) {
    if (raw is! Map) continue;
    final mode = (raw['playback_mode'] ?? '').toString();
    // HLS servers expose a stitched single-file download, so they belong in the
    // same list as direct MP4 servers.
    if (mode != 'mp4' && mode != 'hls') continue;
    // A server that plays is a server that can be saved. Older bundles ship
    // MP4 servers with no `download_url`, and rejecting them here is what made
    // a perfectly streamable episode say "stream-only" — fall back to the very
    // URL the player opens. (HLS keeps using the bundle's stitched file: the
    // playlist itself is filtered out by isPlaylistUrl.)
    final direct = (raw['download_url'] ?? '').toString();
    final url = direct.isNotEmpty
        ? direct
        : (mode == 'mp4' ? (raw['stream_url'] ?? '').toString() : '');
    final quality = (raw['quality'] ?? 'MP4').toString();
    add('${raw['name'] ?? 'Direct MP4'} · $quality', raw['audio'], url,
        downloadHeight(quality));
  }

  options.sort((a, b) {
    final audioRank = (a.audio == preferredAudio ? 0 : 1)
        .compareTo(b.audio == preferredAudio ? 0 : 1);
    if (audioRank != 0) return audioRank;
    final aHeight = a.height == 0 ? 1 << 20 : a.height;
    final bHeight = b.height == 0 ? 1 << 20 : b.height;
    return aHeight.compareTo(bHeight);
  });
  return options;
}

/// Applies the saved "download_quality" preference.
///
/// Accepted values:
///  * `best` — highest resolution the servers offer;
///  * `smallest` — smallest available file;
///  * `360` / `480` / `720` / `1080` — the highest resolution at or below that
///    pixel height, so a 720p cap can never silently download a 1080p file;
///  * anything else (including `ask`) — smallest, as a safe default.
DownloadOption? pickDownloadOption(
    List<DownloadOption> options, String preference) {
  if (options.isEmpty) return null;
  final known = options.where((o) => o.height > 0).toList();
  final pool = known.isEmpty ? [...options] : known;
  if (preference == 'best') {
    pool.sort((a, b) => b.height.compareTo(a.height));
    return pool.first;
  }
  final target = int.tryParse(preference);
  if (target != null && target > 0) {
    final atOrBelow = pool.where((o) => o.height <= target).toList();
    if (atOrBelow.isNotEmpty) {
      atOrBelow.sort((a, b) => b.height.compareTo(a.height));
      return atOrBelow.first;
    }
    // Nothing that small is offered — take the smallest real file.
    pool.sort((a, b) => a.height.compareTo(b.height));
    return pool.first;
  }
  pool.sort((a, b) => a.height.compareTo(b.height));
  return pool.first;
}

/// Human label for a saved download quality preference.
String downloadQualityLabel(String preference) {
  if (preference == 'ask') return 'Ask each time';
  if (preference == 'best') return 'Best available';
  if (preference == 'smallest') return 'Smallest file';
  final height = int.tryParse(preference) ?? 720;
  return 'Up to ${height}p (published files)';
}

/// Where the user left off, per anime + episode, in plain JSON prefs.
class WatchProgress {
  static const _key = 'watch_progress_v1';

  static Future<Map<String, dynamic>> _load() async {
    final p = await SharedPreferences.getInstance();
    try {
      return (json.decode(p.getString(_key) ?? '{}') as Map)
          .cast<String, dynamic>();
    } catch (_) {
      return {};
    }
  }

  static Future<void> _save(Map<String, dynamic> map) async {
    final p = await SharedPreferences.getInstance();
    await p.setString(_key, json.encode(map));
  }

  /// Latest saved position for an episode. Returns null when nothing was
  /// meaningfully started or the episode was nearly finished.
  static Future<int?> position(String animeId, int episode) async {
    final data = await _load();
    final entry = (data[animeId] as Map?)?[episode.toString()];
    if (entry is! Map) return null;
    final pos = (int.tryParse('${entry['posMs'] ?? ''}') ?? 0);
    final dur = (int.tryParse('${entry['durMs'] ?? ''}') ?? 0);
    if (pos < 15000 || (dur > 0 && pos >= dur * 0.95)) return null;
    if (dur > 0 && pos > dur) return null;
    return pos;
  }

  /// The most recently touched episode for this anime, for a resume chip.
  static Future<Map<String, dynamic>?> latest(String animeId) async {
    final data = await _load();
    final forAnime = ((data[animeId] as Map?) ?? {}).cast<String, dynamic>();
    if (forAnime.isEmpty) return null;
    Map<String, dynamic>? best;
    var bestT = -1;
    forAnime.forEach((ep, entry) {
      if (entry is Map) {
        final t = int.tryParse('${entry['updated'] ?? ''}') ?? 0;
        if (t > bestT) {
          bestT = t;
          best = {
            ...entry.cast<String, dynamic>(),
            'ep': int.tryParse(ep) ?? 0
          };
        }
      }
    });
    final b = best;
    if (b == null) return null;
    final pos = int.tryParse((b['posMs'] ?? '').toString()) ?? 0;
    final dur = int.tryParse((b['durMs'] ?? '').toString()) ?? 0;
    if (pos < 15000 || (dur > 0 && pos >= dur * 0.95) || (b['ep'] ?? 0) == 0) {
      return null;
    }
    return b;
  }

  /// Every watched episode, newest first — the Library's History tab.
  static Future<List<Map<String, dynamic>>> history({int limit = 100}) async {
    final data = await _load();
    final rows = <Map<String, dynamic>>[];
    data.forEach((animeId, episodes) {
      if (episodes is! Map) return;
      episodes.forEach((ep, entry) {
        if (entry is! Map) return;
        final pos = int.tryParse('${entry['posMs'] ?? 0}') ?? 0;
        final dur = int.tryParse('${entry['durMs'] ?? 0}') ?? 0;
        rows.add({
          'id': animeId,
          'ep': int.tryParse(ep) ?? 0,
          'title': (entry['title'] ?? 'Anime').toString(),
          'image': (entry['image'] ?? '').toString(),
          'posMs': pos,
          'durMs': dur,
          'updated': int.tryParse('${entry['updated'] ?? 0}') ?? 0,
          'finished': dur > 0 && pos >= dur * 0.95,
        });
      });
    });
    rows.sort((a, b) => (b['updated'] as int).compareTo(a['updated'] as int));
    return rows.take(limit).toList();
  }

  /// Anime ids this device has watched, most recently touched first. Used to
  /// learn a taste profile for Explore without any account.
  static Future<List<String>> recentAnimeIds({int limit = 8}) async {
    final data = await _load();
    final scored = <MapEntry<String, int>>[];
    data.forEach((animeId, episodes) {
      if (episodes is! Map) return;
      var newest = 0;
      episodes.forEach((_, entry) {
        if (entry is Map) {
          final t = int.tryParse('${entry['updated'] ?? 0}') ?? 0;
          if (t > newest) newest = t;
        }
      });
      if (newest > 0) scored.add(MapEntry(animeId, newest));
    });
    scored.sort((a, b) => b.value.compareTo(a.value));
    return scored.take(limit).map((e) => e.key).toList();
  }

  static Future<void> save({
    required String animeId,
    required String animeTitle,
    required String image,
    required int episode,
    required int posMs,
    required int durMs,
  }) async {
    final data = await _load();
    final anime = ((data[animeId] as Map?) ?? {}).cast<String, dynamic>();
    anime[episode.toString()] = {
      'title': animeTitle.substring(0, animeTitle.length.clamp(0, 80)),
      'image': image,
      'posMs': posMs,
      'durMs': durMs,
      'updated': DateTime.now().millisecondsSinceEpoch,
    };
    data[animeId] = anime;
    // Keep the map bounded so prefs never balloon on a long-lived device.
    while (data.length > 60) {
      String? oldest;
      var oldestT = 1 << 40;
      for (final entry in data.entries) {
        final anime = (entry.value as Map?) ?? {};
        var t = 1 << 40;
        for (final row in anime.values) {
          if (row is Map) {
            t = (int.tryParse('${row['updated'] ?? ''}') ?? t);
            if (t < oldestT) {
              oldestT = t;
              oldest = entry.key.toString();
            }
          }
        }
      }
      if (oldest == null) break;
      data.remove(oldest);
    }
    await _save(data);
  }

  static Future<void> clear(String animeId, int episode) async {
    final data = await _load();
    final anime = ((data[animeId] as Map?) ?? {}).cast<String, dynamic>();
    anime.remove(episode.toString());
    data[animeId] = anime;
    await _save(data);
  }

  /// Wipes every resume position (Settings → Clear watch history).
  static Future<void> clearAll() async {
    final p = await SharedPreferences.getInstance();
    await p.remove(_key);
  }

  /// Every in-progress episode, newest first — used by Library.
  static Future<List<Map<String, dynamic>>> all() async {
    final data = await _load();
    final rows = <Map<String, dynamic>>[];
    data.forEach((animeId, value) {
      if (value is! Map) return;
      value.forEach((ep, entry) {
        if (entry is! Map) return;
        final pos = int.tryParse('${entry['posMs'] ?? ''}') ?? 0;
        final dur = int.tryParse('${entry['durMs'] ?? ''}') ?? 0;
        if (pos < 15000 || (dur > 0 && pos >= dur * 0.95)) return;
        rows.add({
          ...entry.cast<String, dynamic>(),
          'anime_id': animeId,
          'ep': int.tryParse('$ep') ?? 0,
        });
      });
    });
        rows.sort((a, b) => (int.tryParse('${b['updated'] ?? ''}') ?? 0)
        .compareTo(int.tryParse('${a['updated'] ?? ''}') ?? 0));
    return rows;
  }
}

/// Playback speed remembered per anime + episode.
///
/// Someone who slows down one talky episode does not want every later episode
/// slowed too, so a per-episode choice wins over the device-wide default that
/// an episode nobody adjusted inherits. Bounded like the resume map so prefs
/// cannot grow without limit.
class EpisodeSpeed {
  static const _key = 'player_speed_episodes_v1';
  static const _max = 200;

  static String _id(String animeId, int episode) => '$animeId|$episode';

  static Future<Map<String, dynamic>> _load() async {
    final p = await SharedPreferences.getInstance();
    try {
      return (json.decode(p.getString(_key) ?? '{}') as Map)
          .cast<String, dynamic>();
    } catch (_) {
      return {};
    }
  }

  /// The speed saved for this episode, or null when it was never changed.
  static Future<double?> read(String animeId, int episode) async {
    if (animeId.isEmpty || episode <= 0) return null;
    final data = await _load();
    final entry = data[_id(animeId, episode)];
    if (entry is! Map) return null;
    final value = double.tryParse('${entry['v'] ?? ''}');
    if (value == null) return null;
    return value.clamp(0.5, 2.0).toDouble();
  }

  static Future<void> write(
      String animeId, int episode, double speed) async {
    if (animeId.isEmpty || episode <= 0) return;
    final data = await _load();
    data[_id(animeId, episode)] = {
      'v': speed.clamp(0.5, 2.0).toDouble(),
      'updated': DateTime.now().millisecondsSinceEpoch,
    };
    while (data.length > _max) {
      String? oldest;
      var oldestT = 1 << 40;
      data.forEach((key, entry) {
        final t = entry is Map
            ? (int.tryParse('${entry['updated'] ?? ''}') ?? 0)
            : 0;
        if (t < oldestT) {
          oldestT = t;
          oldest = key;
        }
      });
      if (oldest == null) break;
      data.remove(oldest);
    }
    final p = await SharedPreferences.getInstance();
    await p.setString(_key, json.encode(data));
  }
}
