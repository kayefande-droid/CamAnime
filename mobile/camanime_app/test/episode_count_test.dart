import 'package:camanime_app/core/episode_count.dart';
import 'package:flutter_test/flutter_test.dart';

/// The payload the Cloudflare backend actually returns for a currently airing
/// 2026 series: no final episode count, no next-episode hint, but 22 episodes
/// in `streaming_metadata`. The app used to show "no episode list" for this.
Map<String, dynamic> airingPayload({int episodes = 22}) => {
      'id': '213298',
      'title': 'Yuruyuru Zukan',
      'status': 'RELEASING',
      'year': 2026,
      'episodes': null,
      'next_airing': null,
      'streaming_metadata': [
        for (var i = 1; i <= episodes; i++)
          {
            'episode': i,
            'title': 'Episode $i',
            'image': '',
            'site': 'kitsu',
            'url': '',
          },
      ],
    };

void main() {
  test('airing series shows the episodes the catalogue published', () {
    expect(episodesToShow(airingPayload()), 22);
  });

  test('airing series never numbers beyond the planned total', () {
    final payload = airingPayload(episodes: 3)
      ..['episode_count'] = 24
      ..['next_airing_episode'] = 4;
    expect(episodesToShow(payload), 3);
  });

  test('latest aired episode wins when the catalogue reports one', () {
    final payload = airingPayload(episodes: 5)..['latest_ep'] = 9;
    expect(episodesToShow(payload), 9);
  });

  test('finished series uses the reported episode count', () {
    final payload = airingPayload(episodes: 26)
      ..['status'] = 'FINISHED'
      ..['episode_count'] = 26;
    expect(episodesToShow(payload), 26);
  });

  test('finished series falls back to the published index', () {
    final payload = airingPayload(episodes: 12)..['status'] = 'FINISHED';
    expect(episodesToShow(payload), 12);
  });

  test('long-running series keeps its real length, not the metadata window', () {
    // One Piece: the server sends 100 metadata rows but the index confirms
    // episode 1115, so the board must not stop at the fetched window.
    final payload = airingPayload(episodes: 100)
      ..['episode_count'] = 1115
      ..['latest_ep'] = 1115;
    expect(episodesToShow(payload), 1115);
  });

  test('no evidence at all still means no rows', () {
    final payload = airingPayload(episodes: 0);
    expect(episodesToShow(payload), 0);
  });
}
