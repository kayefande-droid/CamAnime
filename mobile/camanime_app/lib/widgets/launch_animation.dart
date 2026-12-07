import 'package:flutter/material.dart';

import '../core/cam_ui.dart';

/// Branded cold-start animation shown while the first catalogue request runs.
///
/// This replaces the blank/standard loading screen: the mark settles in, the
/// wordmark rises under it and a thin accent line tracks the boot. It is a
/// fixed ~1.7s sequence, never a progress spinner pretending to know how long
/// the network will take, and it hands control back through [onDone] even if
/// the animation finishes before the catalogue does.
///
/// Reduced-motion users (and `flutter test`) skip straight to [onDone].
class LaunchAnimation extends StatefulWidget {
  const LaunchAnimation({super.key, required this.onDone});

  final VoidCallback onDone;

  @override
  State<LaunchAnimation> createState() => _LaunchAnimationState();
}

class _LaunchAnimationState extends State<LaunchAnimation>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1700),
  );

  late final Animation<double> _glow = CurvedAnimation(
    parent: _controller,
    curve: const Interval(0, .6, curve: Curves.easeOutCubic),
  );
  late final Animation<double> _mark = CurvedAnimation(
    parent: _controller,
    curve: const Interval(.04, .55, curve: Curves.easeOutBack),
  );
  late final Animation<double> _word = CurvedAnimation(
    parent: _controller,
    curve: const Interval(.22, .68, curve: Curves.easeOutCubic),
  );
  late final Animation<double> _tagline = CurvedAnimation(
    parent: _controller,
    curve: const Interval(.38, .82, curve: Curves.easeOut),
  );
  late final Animation<double> _line = CurvedAnimation(
    parent: _controller,
    curve: const Interval(.12, .96, curve: Curves.easeInOutCubic),
  );

  bool _done = false;
  bool _motionChecked = false;

  @override
  void initState() {
    super.initState();
    _controller.addStatusListener((status) {
      if (status == AnimationStatus.completed) _finish();
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_motionChecked) return;
    _motionChecked = true;
    // Honour the platform's reduce-motion setting instead of animating anyway.
    if (MediaQuery.maybeOf(context)?.disableAnimations ?? false) {
      _controller.value = 1;
      WidgetsBinding.instance.addPostFrameCallback((_) => _finish());
      return;
    }
    _controller.forward();
  }

  void _finish() {
    if (_done) return;
    _done = true;
    widget.onDone();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: CamColors.bg,
      child: Semantics(
        label: 'CamAnime is starting',
        container: true,
        child: Stack(
          fit: StackFit.expand,
          children: [
            _backdrop(),
            Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  _logo(),
                  const SizedBox(height: 20),
                  _title(),
                  const SizedBox(height: 9),
                  _tag(),
                  const SizedBox(height: 30),
                  _progress(),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Soft accent bloom behind the mark; it lifts as the mark settles.
  Widget _backdrop() {
    return AnimatedBuilder(
      animation: _glow,
      builder: (context, _) {
        final t = _glow.value;
        return Transform.scale(
          scale: 0.92 + 0.18 * t,
          child: Opacity(
            opacity: 0.55 * t,
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: RadialGradient(
                  colors: [
                    CamColors.brandBlue.withValues(alpha: 0.22),
                    CamColors.bg.withValues(alpha: 0),
                  ],
                  radius: 0.72,
                ),
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _logo() {
    return FadeTransition(
      opacity: _mark,
      child: ScaleTransition(
        scale: Tween<double>(begin: 0.86, end: 1).animate(_mark),
        child: Semantics(
          label: 'CamAnime',
          child: const CamMark(
              size: 132, glow: true, key: ValueKey('launch-mark')),
        ),
      ),
    );
  }

  Widget _title() {
    return FadeTransition(
      opacity: _word,
      child: SlideTransition(
        position: Tween<Offset>(
          begin: const Offset(0, 0.28),
          end: Offset.zero,
        ).animate(_word),
        child: ShaderMask(
          shaderCallback: (bounds) => const LinearGradient(
            begin: Alignment.centerLeft,
            end: Alignment.centerRight,
            colors: [
              CamColors.brandCyan,
              CamColors.brandBlue,
              CamColors.brandViolet,
            ],
            stops: [0, .55, 1],
          ).createShader(bounds),
          child: const Text(
            'CamAnime',
            style: TextStyle(
              color: Colors.white,
              fontSize: 27,
              fontWeight: FontWeight.w900,
              letterSpacing: 0.4,
            ),
          ),
        ),
      ),
    );
  }

  Widget _tag() {
    return FadeTransition(
      opacity: _tagline,
      child: const Text(
        'WATCH · DISCOVER · ENJOY',
        style: TextStyle(
          color: CamColors.inkDim,
          fontSize: 10,
          fontWeight: FontWeight.w700,
          letterSpacing: 2.6,
        ),
      ),
    );
  }

  /// One thin line, filled left to right. No spinner, no fake percentage.
  Widget _progress() {
    return FadeTransition(
      opacity: _tagline,
      child: SizedBox(
        width: 128,
        height: 2,
        child: AnimatedBuilder(
          animation: _line,
          builder: (context, _) => Align(
            alignment: Alignment.centerLeft,
            child: FractionallySizedBox(
              widthFactor: _line.value.clamp(0.0, 1.0),
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    colors: [
                      CamColors.brandCyan.withValues(alpha: 0.35),
                      CamColors.brandViolet,
                    ],
                  ),
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
