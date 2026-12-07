import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:camanime_app/main.dart';
import 'package:camanime_app/widgets/launch_animation.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() {
    HttpOverrides.global = _NoNetworkHttpOverrides();
  });

  setUp(() {
    SharedPreferences.setMockInitialValues({'tutorial_done': true});
  });

  testWidgets(
      'CamAnime home renders primary navigation and catalogue loading state',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(430, 932);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(const CamAnimeApp(showLaunchAnimation: false));
    await tester.pump();

    await tester.pump(const Duration(seconds: 1));
    // The masthead is the brand artwork, not a text node, so assert the asset
    // by key and check the surrounding chrome that must always be present.
    expect(find.byKey(const ValueKey('camanime-brand-logo')), findsOneWidget);
    expect(find.text('CATALOGUE'), findsOneWidget); // eyebrow copy is uppercased
    expect(find.text('Home'), findsOneWidget);
    expect(find.text('Library'), findsOneWidget);
    expect(find.text('Downloading'), findsNothing);
    expect(find.text('Nothing saved yet'), findsNothing);
  });

  testWidgets('the launch animation hands control back after the intro',
      (WidgetTester tester) async {
    var done = false;
    await tester.pumpWidget(MaterialApp(
      home: LaunchAnimation(onDone: () => done = true),
    ));
    expect(find.byKey(const ValueKey('launch-mark')), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 1750));
    expect(done, isTrue);
  });

  testWidgets('library shows empty state when nothing is downloaded',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(430, 932);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(const CamAnimeApp(showLaunchAnimation: false));
    await tester.pump();
    await tester.tap(find.text('Library'));
    await tester.pump();
    // Let the real async work finish (file scan plus the API retry backoff);
    // fake-async pumps alone cannot drive IO.
    await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 1200)));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));

    expect(find.text('My Library'), findsWidgets);
    expect(find.text('Nothing saved yet'), findsOneWidget);
  });
}

class _NoNetworkHttpOverrides extends HttpOverrides {
  @override
  HttpClient createHttpClient(SecurityContext? context) => _FailingHttpClient();
}

class _FailingHttpClient implements HttpClient {
  @override
  dynamic noSuchMethod(Invocation invocation) {
    throw const SocketException('Network disabled in widget tests');
  }
}
