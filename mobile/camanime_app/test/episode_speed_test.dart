import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:camanime_app/core/models.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() => SharedPreferences.setMockInitialValues({}));

  test('an episode nobody adjusted has no saved speed', () async {
    expect(await EpisodeSpeed.read('205896', 1), isNull);
  });

  test('each episode keeps its own speed', () async {
    await EpisodeSpeed.write('205896', 1, 1.25);
    await EpisodeSpeed.write('205896', 2, 1.5);
    await EpisodeSpeed.write('16498', 1, 0.75);

    expect(await EpisodeSpeed.read('205896', 1), 1.25);
    expect(await EpisodeSpeed.read('205896', 2), 1.5);
    expect(await EpisodeSpeed.read('16498', 1), 0.75);
    expect(await EpisodeSpeed.read('16498', 2), isNull);
  });

  test('corrupt or out-of-range values never break playback', () async {
    await EpisodeSpeed.write('205896', 3, 9.0);
    expect(await EpisodeSpeed.read('205896', 3), 2.0);

    SharedPreferences.setMockInitialValues({
      'player_speed_episodes_v1': '{not json',
    });
    expect(await EpisodeSpeed.read('205896', 1), isNull);
  });
}
