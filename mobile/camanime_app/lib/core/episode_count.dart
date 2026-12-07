/// How many episode rows a title should show.
///
/// The catalogue is the source of truth for what has actually aired: for an
/// ongoing series it reports the episodes it knows about in `streaming_metadata`
/// and often has no final episode count at all. This rule used to live inside
/// the detail screen and returned 0 whenever `latest_ep` and
/// `next_airing_episode` were both missing — which is exactly the payload the
/// Cloudflare backend sends for a currently airing show, so the board claimed
/// "No episode list has been published" while 22 real episodes sat in the same
/// response.
library;

/// Episode numbers the catalogue published, in order.
List<int> publishedEpisodeNumbers(Map info) {
  final rows = info['streaming_metadata'];
  final numbers = <int>[];
  if (rows is List) {
    for (var i = 0; i < rows.length; i++) {
      final row = rows[i];
      final raw = row is Map ? (row['episode'] ?? row['number']) : null;
      final parsed = int.tryParse('${raw ?? ''}') ?? (i + 1);
      if (parsed > 0) numbers.add(parsed);
    }
  }
  return numbers..sort();
}

/// Airing series are capped at what has been released, never at AniList's
/// planned total: numbering up to the planned count draws rows for episodes
/// that have not aired. When the catalogue itself lists episodes, that list is
/// the best evidence of what is out, so it is used before giving up.
int episodesToShow(Map info) {
  final aired = int.tryParse('${info['latest_ep'] ?? ''}') ?? 0;
  final rawNext = info['next_airing_episode'];
  final next = int.tryParse(rawNext is Map
          ? '${rawNext['episode'] ?? ''}'
          : '${rawNext ?? ''}') ??
      0;
  final status = '${info['status'] ?? ''}'.toLowerCase();
  final airing = status.contains('releas') || status.contains('airing');
  final reported = int.tryParse(
          '${info['episode_count'] ?? info['total_episodes'] ?? info['episodes'] ?? ''}') ??
      0;
  final published = publishedEpisodeNumbers(info);

  // 2000 covers every long-running series (One Piece, Detective Conan) while
  // still stopping a bad payload from trying to draw an unbounded list. The
  // board builds rows lazily, so the cap is a sanity check, not a page size.
  int clampCount(int n) => n > 2000 ? 2000 : (n > 0 ? n : 0);

  if (airing) {
    final confirmed = aired > 0
        ? aired
        : (next > 1
            ? next - 1
            : (published.isNotEmpty
                ? published.last
                : (reported > 0 ? reported : 0)));
    return clampCount(confirmed);
  }
  final finished = reported > 0
      ? reported
      : (published.isNotEmpty ? published.last : aired);
  return clampCount(finished);
}
