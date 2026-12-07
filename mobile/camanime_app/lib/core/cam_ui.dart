import 'dart:math' as math;

import 'package:flutter/material.dart';

/// CamAnime design language — "cinema print".
///
/// Warm graphite instead of blue-black glass, a single vermilion accent that
/// owns every action, hairline rules instead of floating rounded cards, and
/// tight editorial type. The sharp corners are deliberate: the app should read
/// like a printed cinema programme, not a stack of bubbles.
class CamColors {
  static const bg = Color(0xFF0C0B0A);
  static const surface = Color(0xFF151311);
  static const surfaceAlt = Color(0xFF1E1A17);
  static const surfaceHigh = Color(0xFF2A2521);
  static const line = Color(0xFF332C27);
  static const ink = Color(0xFFF4EFE8);
  static const inkDim = Color(0xFFA79C90);
  static const accent = Color(0xFFFF4D2E);
  static const accentAlt = Color(0xFFE8C08A);
  // Brand mark gradient — kept from the original CamAnime logo so the app
  // wears the identity people already recognise.
  static const brandCyan = Color(0xFF29C8F2);
  static const brandBlue = Color(0xFF2F80FF);
  static const brandViolet = Color(0xFF7C4DFF);
  static const success = Color(0xFF7BC99A);
  static const info = Color(0xFF7BA7D7);
  static const danger = Color(0xFFFF5A5F);
}

/// Deliberately tight. Artwork carries the roundness; the chrome stays square.
class CamRadius {
  static const sm = 4.0;
  static const md = 8.0;
  static const lg = 12.0;
  static const xl = 16.0;
}

class CamSpace {
  static const xs = 6.0;
  static const sm = 10.0;
  static const md = 16.0;
  static const lg = 22.0;
  static const xl = 30.0;
}

/// Dark editorial theme. `seed` comes from the user's accent choice, so the
/// whole interface re-tints without the layout changing underneath it.
ThemeData camTheme({required Color seed, required Color background}) {
  final scheme = ColorScheme.fromSeed(
    seedColor: seed,
    brightness: Brightness.dark,
  ).copyWith(
    surface: CamColors.surface,
    primary: seed,
    onPrimary: Colors.white,
    secondary: CamColors.accentAlt,
    error: CamColors.danger,
  );
  final base = ThemeData.dark(useMaterial3: true);
  final text = base.textTheme
      .apply(bodyColor: CamColors.ink, displayColor: CamColors.ink)
      .copyWith(
    displaySmall: const TextStyle(
      fontSize: 34,
      height: 1.04,
      fontWeight: FontWeight.w900,
      letterSpacing: -1.1,
      color: CamColors.ink,
    ),
    headlineMedium: const TextStyle(
      fontSize: 26,
      height: 1.08,
      fontWeight: FontWeight.w900,
      letterSpacing: -0.8,
      color: CamColors.ink,
    ),
    titleLarge: const TextStyle(
      fontSize: 19,
      height: 1.15,
      fontWeight: FontWeight.w800,
      letterSpacing: -0.4,
      color: CamColors.ink,
    ),
    titleMedium: const TextStyle(
      fontSize: 15,
      height: 1.2,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.2,
      color: CamColors.ink,
    ),
    bodyMedium: const TextStyle(
      fontSize: 13.5,
      height: 1.5,
      color: CamColors.inkDim,
    ),
    labelSmall: const TextStyle(
      fontSize: 10,
      fontWeight: FontWeight.w800,
      letterSpacing: 1.7,
      color: CamColors.inkDim,
    ),
  );
  return base.copyWith(
    scaffoldBackgroundColor: background,
    colorScheme: scheme,
    textTheme: text,
    // One motion language for every push: a short fade with a 3.5% lift, so
    // pages open instead of snapping. Reduced-motion still shortens it.
    pageTransitionsTheme: const PageTransitionsTheme(builders: {
      TargetPlatform.android: CamPageTransitionsBuilder(),
      TargetPlatform.iOS: CamPageTransitionsBuilder(),
      TargetPlatform.windows: CamPageTransitionsBuilder(),
      TargetPlatform.macOS: CamPageTransitionsBuilder(),
      TargetPlatform.linux: CamPageTransitionsBuilder(),
    }),
    splashFactory: InkSparkle.splashFactory,
    appBarTheme: const AppBarTheme(
      backgroundColor: Colors.transparent,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(
        fontSize: 19,
        fontWeight: FontWeight.w800,
        color: CamColors.ink,
        letterSpacing: -0.4,
      ),
    ),
    cardTheme: CardThemeData(
      color: CamColors.surface,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(CamRadius.lg),
        side: const BorderSide(color: CamColors.line),
      ),
    ),
    dividerTheme: const DividerThemeData(
      color: CamColors.line,
      thickness: 1,
      space: 1,
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: CamColors.surfaceAlt,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(CamRadius.md),
        borderSide: const BorderSide(color: CamColors.line),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(CamRadius.md),
        borderSide: const BorderSide(color: CamColors.line),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(CamRadius.md),
        borderSide: BorderSide(color: seed, width: 1.4),
      ),
      hintStyle: const TextStyle(color: CamColors.inkDim, fontSize: 13),
    ),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: CamColors.surfaceHigh,
      contentTextStyle: const TextStyle(color: CamColors.ink, fontSize: 13),
      shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(CamRadius.md)),
      behavior: SnackBarBehavior.floating,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: seed,
        foregroundColor: Colors.white,
        textStyle: const TextStyle(
            fontWeight: FontWeight.w800, fontSize: 13.5, letterSpacing: 0.2),
        minimumSize: const Size(0, 50),
        shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(CamRadius.md)),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: CamColors.ink,
        side: const BorderSide(color: CamColors.line),
        textStyle: const TextStyle(
            fontWeight: FontWeight.w700, fontSize: 13.5, letterSpacing: 0.2),
        minimumSize: const Size(0, 50),
        shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(CamRadius.md)),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: seed,
        textStyle: const TextStyle(
            fontWeight: FontWeight.w800, fontSize: 12.5, letterSpacing: 0.3),
      ),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: CamColors.surfaceAlt,
      side: const BorderSide(color: CamColors.line),
      labelStyle: const TextStyle(color: CamColors.ink, fontSize: 11.5),
      shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(CamRadius.sm)),
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: seed),
    tabBarTheme: const TabBarThemeData(
      labelColor: CamColors.ink,
      unselectedLabelColor: CamColors.inkDim,
      indicatorSize: TabBarIndicatorSize.label,
      dividerColor: Colors.transparent,
      labelStyle: TextStyle(
          fontSize: 12, fontWeight: FontWeight.w800, letterSpacing: 0.6),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: CamColors.surface,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(CamRadius.xl)),
      ),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: CamColors.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(CamRadius.lg),
        side: const BorderSide(color: CamColors.line),
      ),
    ),
  );
}

/// CamAnime's mark — the original play-arrow from the brand logo, redrawn as a
/// vector so it stays crisp from a 20 px app bar to the launcher-sized intro.
///
/// The arrow keeps its notch (the negative triangle inside the play head) and
/// the cyan → blue → violet gradient of the first logo; a clipped sheen and a
/// hairline edge give it depth on the warm graphite surfaces without turning it
/// into a glassy chip.
class CamMark extends StatelessWidget {
  final double size;
  final bool glow;

  const CamMark({super.key, this.size = 40, this.glow = false});

  @override
  Widget build(BuildContext context) {
    final mark = SizedBox(
      width: size,
      height: size,
      child: CustomPaint(painter: const _CamMarkPainter(), isComplex: false),
    );
    if (!glow) return mark;
    return DecoratedBox(
      decoration: BoxDecoration(boxShadow: [
        BoxShadow(
          color: CamColors.brandCyan.withValues(alpha: .30),
          blurRadius: size * .45,
          spreadRadius: size * .01,
        ),
        BoxShadow(
          color: CamColors.brandViolet.withValues(alpha: .28),
          blurRadius: size * .70,
          spreadRadius: size * .03,
        ),
      ]),
      child: mark,
    );
  }
}

class _CamMarkPainter extends CustomPainter {
  const _CamMarkPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final rect = Offset.zero & size;

    final outer = Path()
      ..moveTo(w * .055, h * .055)
      ..lineTo(w * .96, h * .50)
      ..lineTo(w * .055, h * .945)
      ..close();
    final notch = Path()
      ..moveTo(w * .255, h * .30)
      ..lineTo(w * .745, h * .50)
      ..lineTo(w * .255, h * .70)
      ..close();
    final mark = Path.combine(PathOperation.difference, outer, notch);

    // A soft shadow keeps the arrow seated on dark cards instead of floating.
    canvas.drawPath(
      mark.shift(Offset(0, h * .02)),
      Paint()
        ..color = const Color(0xFF000000).withValues(alpha: .38)
        ..maskFilter = MaskFilter.blur(BlurStyle.normal, w * .05),
    );

    canvas.drawPath(
      mark,
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            CamColors.brandCyan,
            CamColors.brandBlue,
            CamColors.brandViolet,
          ],
          stops: [0, .52, 1],
        ).createShader(rect),
    );

    // Clipped sheen: light falls across the leading edge only, so the arrow
    // reads as a solid object rather than a flat sticker.
    canvas.save();
    canvas.clipPath(mark);
    canvas.drawRect(
      rect,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.centerRight,
          colors: [
            Colors.white.withValues(alpha: .30),
            Colors.white.withValues(alpha: 0),
          ],
        ).createShader(rect),
    );
    canvas.restore();

    // Hairline edge for small sizes, where the gradient alone loses definition.
    canvas.drawPath(
      mark,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = math.max(.8, w * .012)
        ..color = Colors.white.withValues(alpha: .16),
    );
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Fade + lift used by every route push.
class CamPageTransitionsBuilder extends PageTransitionsBuilder {
  const CamPageTransitionsBuilder();

  @override
  Widget buildTransitions<T>(
    PageRoute<T> route,
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    if (route.isFirst) return child;
    final curved = CurvedAnimation(
      parent: animation,
      curve: Curves.easeOutCubic,
      reverseCurve: Curves.easeInCubic,
    );
    return FadeTransition(
      opacity: curved,
      child: SlideTransition(
        position: Tween<Offset>(
          begin: const Offset(0, .035),
          end: Offset.zero,
        ).animate(curved),
        child: child,
      ),
    );
  }
}

/// Page banner for the menu surfaces (Explore, Library, Settings): a warm
/// gradient shelf, the brand mark and an editorial title block.
class CamPageHeader extends StatelessWidget {
  final String eyebrow;
  final String title;
  final String? subtitle;
  final Widget? trailing;
  final bool showMark;

  const CamPageHeader({
    super.key,
    required this.eyebrow,
    required this.title,
    this.subtitle,
    this.trailing,
    this.showMark = true,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(18, 22, 14, 18),
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [CamColors.surfaceAlt, CamColors.bg],
        ),
        border: Border(bottom: BorderSide(color: CamColors.line)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (showMark) ...[
            const CamMark(size: 42),
            const SizedBox(width: 14),
          ],
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                CamEyebrow(eyebrow),
                const SizedBox(height: 7),
                Text(
                  title,
                  style: const TextStyle(
                    fontSize: 28,
                    height: 1.04,
                    fontWeight: FontWeight.w900,
                    letterSpacing: -1.0,
                    color: CamColors.ink,
                  ),
                ),
                if (subtitle != null) ...[
                  const SizedBox(height: 4),
                  Text(
                    subtitle!,
                    style: const TextStyle(
                        color: CamColors.inkDim, fontSize: 12, height: 1.35),
                  ),
                ],
              ],
            ),
          ),
          if (trailing != null) trailing!,
        ],
      ),
    );
  }
}

/// Small uppercase kicker preceded by a short rule — the app's signature
/// editorial label. Used above section titles and inside hero cards.
class CamEyebrow extends StatelessWidget {
  final String text;
  final Color color;
  final double ruleWidth;
  const CamEyebrow(
    this.text, {
    super.key,
    this.color = CamColors.accent,
    this.ruleWidth = 16,
  });

  @override
  Widget build(BuildContext context) => Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(width: ruleWidth, height: 1.5, color: color),
          const SizedBox(width: 8),
          Text(
            text.toUpperCase(),
            style: TextStyle(
              color: color,
              fontSize: 9.5,
              fontWeight: FontWeight.w900,
              letterSpacing: 1.9,
            ),
          ),
        ],
      );
}

/// Full-bleed hairline rule.
class CamRule extends StatelessWidget {
  final double indent;
  const CamRule({super.key, this.indent = 0});
  @override
  Widget build(BuildContext context) => Padding(
        padding: EdgeInsets.only(left: indent),
        child: const Divider(height: 1, thickness: 1, color: CamColors.line),
      );
}

/// Section heading with a kicker rule, optional index number and trailing
/// action. The index is printed in the accent so long home pages read as a
/// numbered programme (01, 02, 03 …).
class CamSectionTitle extends StatelessWidget {
  final String title;
  final String? eyebrow;
  final String? index;
  final Widget? action;
  final EdgeInsetsGeometry padding;

  const CamSectionTitle(
    this.title, {
    super.key,
    this.eyebrow,
    this.index,
    this.action,
    this.padding = const EdgeInsets.fromLTRB(16, 26, 16, 12),
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: padding,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (eyebrow != null || index != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: Row(
                      children: [
                        if (index != null) ...[
                          Text(
                            index!,
                            style: const TextStyle(
                              color: CamColors.accent,
                              fontSize: 9.5,
                              fontWeight: FontWeight.w900,
                              letterSpacing: 1.9,
                            ),
                          ),
                          Container(
                            width: 12,
                            height: 1.5,
                            margin: const EdgeInsets.symmetric(horizontal: 8),
                            color: CamColors.accent,
                          ),
                        ],
                        Expanded(
                          child: Text(
                            (eyebrow ?? '').toUpperCase(),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: CamColors.inkDim,
                              fontSize: 9.5,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 1.9,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                Text(
                  title,
                  style: const TextStyle(
                    fontSize: 19,
                    fontWeight: FontWeight.w900,
                    letterSpacing: -0.5,
                    color: CamColors.ink,
                  ),
                ),
              ],
            ),
          ),
          if (action != null) action!,
        ],
      ),
    );
  }
}

/// Rounded surface with a hairline border — the app's base building block.
class CamCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;
  final Color? color;
  final Gradient? gradient;
  final Border? border;
  final double radius;

  const CamCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(CamSpace.md),
    this.onTap,
    this.color,
    this.gradient,
    this.border,
    this.radius = CamRadius.lg,
  });

  @override
  Widget build(BuildContext context) {
    final content = Container(
      padding: padding,
      decoration: BoxDecoration(
        color: gradient == null ? (color ?? CamColors.surface) : null,
        gradient: gradient,
        borderRadius: BorderRadius.circular(radius),
        border: border ?? Border.all(color: CamColors.line),
      ),
      child: child,
    );
    if (onTap == null) return content;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(radius),
        child: content,
      ),
    );
  }
}

/// Square metadata tag — uppercase, tabular, never pill-shaped.
class MetaPill extends StatelessWidget {
  final String text;
  final IconData? icon;
  final Color color;
  const MetaPill(this.text,
      {super.key, this.icon, this.color = CamColors.inkDim});

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3.5),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.10),
          borderRadius: BorderRadius.circular(CamRadius.sm),
          border: Border.all(color: color.withValues(alpha: 0.30)),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          if (icon != null) ...[
            Icon(icon, size: 11, color: color),
            const SizedBox(width: 4),
          ],
          Text(
            text.toUpperCase(),
            style: TextStyle(
              color: color,
              fontSize: 9.5,
              fontWeight: FontWeight.w900,
              letterSpacing: 0.7,
            ),
          ),
        ]),
      );
}

/// Solid vermilion primary action used for playback.
class CamPrimaryButton extends StatelessWidget {
  final String label;
  final IconData icon;
  final VoidCallback? onPressed;
  final bool expand;
  const CamPrimaryButton({
    super.key,
    required this.label,
    this.icon = Icons.play_arrow_rounded,
    this.onPressed,
    this.expand = true,
  });

  @override
  Widget build(BuildContext context) {
    final button = FilledButton.icon(
      style: FilledButton.styleFrom(
        backgroundColor: CamColors.accent,
        foregroundColor: Colors.white,
        minimumSize: const Size(0, 50),
        padding: const EdgeInsets.symmetric(horizontal: 18),
        shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(CamRadius.md)),
        textStyle: const TextStyle(
            fontWeight: FontWeight.w900, fontSize: 13.5, letterSpacing: 0.4),
      ),
      onPressed: onPressed,
      icon: Icon(icon, size: 20),
      label: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis),
    );
    return expand ? SizedBox(width: double.infinity, child: button) : button;
  }
}

class CamGhostButton extends StatelessWidget {
  final String label;
  final IconData icon;
  final VoidCallback? onPressed;
  final bool expand;
  const CamGhostButton({
    super.key,
    required this.label,
    this.icon = Icons.download_rounded,
    this.onPressed,
    this.expand = true,
  });

  @override
  Widget build(BuildContext context) {
    final button = OutlinedButton.icon(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(0, 50),
        padding: const EdgeInsets.symmetric(horizontal: 16),
        side: const BorderSide(color: CamColors.line),
        backgroundColor: Colors.transparent,
        foregroundColor: CamColors.ink,
        shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(CamRadius.md)),
        textStyle: const TextStyle(
            fontWeight: FontWeight.w800, fontSize: 13, letterSpacing: 0.3),
      ),
      onPressed: onPressed,
      icon: Icon(icon, size: 19),
      label: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis),
    );
    return expand ? SizedBox(width: double.infinity, child: button) : button;
  }
}

class EmptyState extends StatelessWidget {
  final IconData icon;
  final String title;
  final String message;
  final Widget? action;
  const EmptyState({
    super.key,
    required this.icon,
    required this.title,
    required this.message,
    this.action,
  });

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 30, vertical: 46),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: CamColors.surface,
              borderRadius: BorderRadius.circular(CamRadius.md),
              border: Border.all(color: CamColors.line),
            ),
            child: Icon(icon, size: 28, color: CamColors.accent),
          ),
          const SizedBox(height: 16),
          Text(title,
              textAlign: TextAlign.center,
              style: const TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w900,
                  letterSpacing: -0.4)),
          const SizedBox(height: 6),
          Text(message,
              textAlign: TextAlign.center,
              style: const TextStyle(
                  color: CamColors.inkDim, fontSize: 12.5, height: 1.5)),
          if (action != null) ...[const SizedBox(height: 18), action!],
        ]),
      );
}

/// Thin progress line used by downloads.
class CamProgress extends StatelessWidget {
  final double? value;
  final Color color;
  final double height;
  const CamProgress({
    super.key,
    required this.value,
    this.color = CamColors.accent,
    this.height = 4,
  });

  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: BorderRadius.circular(1),
        child: LinearProgressIndicator(
          value: value,
          minHeight: height,
          backgroundColor: CamColors.surfaceHigh,
          valueColor: AlwaysStoppedAnimation(color),
        ),
      );
}

class CamSkeleton extends StatelessWidget {
  final double height;
  final double? width;
  final double radius;
  const CamSkeleton({super.key, this.height = 12, this.width, this.radius = 4});

  @override
  Widget build(BuildContext context) => Container(
        height: height,
        width: width,
        decoration: BoxDecoration(
          color: CamColors.surfaceAlt,
          borderRadius: BorderRadius.circular(radius),
        ),
      );
}

String compactBytes(int bytes) {
  if (bytes <= 0) return '0 MB';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  var size = bytes.toDouble();
  var unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  final digits = size >= 100 || unit <= 1 ? 0 : 1;
  return '${size.toStringAsFixed(digits)} ${units[unit]}';
}

String compactDuration(Duration d) {
  final h = d.inHours;
  final m = d.inMinutes.remainder(60);
  if (h > 0) return '${h}h ${m}m';
  return '${m}m';
}
