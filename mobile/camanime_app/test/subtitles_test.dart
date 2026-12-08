import 'package:flutter_test/flutter_test.dart';

import 'package:camanime_app/core/models.dart';
import 'package:camanime_app/screens/player_screen.dart';

void main() {
  group('parseSubtitleCues', () {
    test('parses WebVTT cues with tags and entities', () {
      const vtt = 'WEBVTT\n\n'
          '1\n'
          '00:00:01.500 --> 00:00:03.000 align:middle\n'
          '<i>Hello</i> there\n'
          '\n'
          '00:00:04.000 --> 00:00:05.250\n'
          'Tom &amp; Jerry\n'
          'second line\n';
      final cues = parseSubtitleCues(vtt);
      expect(cues, hasLength(2));
      expect(cues.first.startMs, 1500);
      expect(cues.first.endMs, 3000);
      expect(cues.first.text, 'Hello there');
      expect(cues.last.text, 'Tom & Jerry\nsecond line');
    });

    test('parses SRT comma timings and skips malformed blocks', () {
      const srt = '1\r\n'
          '00:00:00,000 --> 00:00:02,000\r\n'
          'Line one\r\n'
          '\r\n'
          '2\r\n'
          '00:00:09,000 --> 00:00:08,000\r\n'
          'Backwards range is dropped\r\n'
          '\r\n'
          '3\r\n'
          '00:00:10,000 --> 00:00:11,000\r\n'
          'Line two\r\n';
      final cues = parseSubtitleCues(srt);
      expect(cues, hasLength(2));
      expect(cues[1].startMs, 10000);
      expect(cues[1].text, 'Line two');
    });

    test('tolerates junk and empty input', () {
      expect(parseSubtitleCues(''), isEmpty);
      expect(parseSubtitleCues('not a subtitle file'), isEmpty);
    });
  });

  test('englishSubtitleTrack prefers English, then default, then first', () {
    const french = SubtitleTrack(url: '/a', lang: 'French');
    const english = SubtitleTrack(url: '/b', lang: 'en-US');
    const arabic = SubtitleTrack(url: '/c', lang: 'ar', isDefault: true);

    expect(englishSubtitleTrack([french, english])?.url, '/b');
    expect(englishSubtitleTrack([french, arabic])?.url, '/c');
    expect(englishSubtitleTrack([french])?.url, '/a');
    expect(englishSubtitleTrack(const []), isNull);
    // "french" must never match the "en" language code.
    expect(french.isEnglish, isFalse);
    expect(english.isEnglish, isTrue);
  });

  test('subtitleTracksFromServer resolves paths and de-duplicates', () {
    final tracks = subtitleTracksFromServer({
      'subtitles': [
        {'url': '/api/proxy/subtitle?url=a', 'lang': 'English', 'default': true},
        {'url': '/api/proxy/subtitle?url=a', 'lang': 'English'},
        {'url': '', 'lang': 'English'},
      ],
    }, (path) => 'https://host$path');
    expect(tracks, hasLength(1));
    expect(tracks.first.url, startsWith('https://host/api/proxy/subtitle'));
    expect(tracks.first.isDefault, isTrue);
  });
}
