/**
 * Keeping the focused field and the screen's main action above the keyboard,
 * in plain JavaScript so no new development build is needed.
 *
 * Why not the platform: since Expo SDK 54 Android apps draw edge to edge, and
 * then `adjustResize` (Expo's `softwareKeyboardLayoutMode: 'resize'`, the
 * default) no longer shrinks the window, so the keyboard simply covers the
 * bottom of the screen. Every Screen therefore measures how far the keyboard
 * reaches into it and gives that much room back at the bottom (the footer
 * moves up with it), and every TextField reports when it is focused so the
 * Screen can scroll it into view.
 */
import { type ComponentRef, type ReactNode, type RefObject, createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  type KeyboardEvent,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  ScrollView,
  type StyleProp,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** What a ref to a View holds: the native element, which can measure itself. */
export type ViewHandle = ComponentRef<typeof View>;

/** Space kept between a focused field and the keyboard or the top of the screen. */
const FIELD_MARGIN = 24;

/** Lets a field ask the screen around it to scroll it into view. */
const RevealContext = createContext<((field: ViewHandle | null) => void) | null>(null);

/** For a field: call the result from `onFocus` with the field's outer View. */
export function useRevealOnFocus(): (field: ViewHandle | null) => void {
  return useContext(RevealContext) ?? noop;
}

function noop(): void {}

/**
 * How many points the keyboard covers at the bottom of `container`, which
 * should reach the bottom of the window. Zero while the keyboard is down, or
 * when the platform has already made room (non-edge-to-edge Android, iOS
 * modals that resize).
 */
export function useKeyboardOverlap(container: RefObject<ViewHandle | null>): number {
  const [overlap, setOverlap] = useState(0);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = (event: KeyboardEvent) => {
      const keyboardTop = event.endCoordinates.screenY;
      const view = container.current;
      if (view === null) return;
      view.measureInWindow((_x, y, _width, height) => {
        // The safe-area bottom (gesture bar) is under the keyboard now, so the
        // footer's own bottom padding already covers that much of the overlap.
        const covered = Math.max(0, y + height - keyboardTop);
        setOverlap(Math.max(0, covered - insets.bottom));
      });
    };
    const show = Keyboard.addListener(showEvent, onShow);
    const hide = Keyboard.addListener(hideEvent, () => setOverlap(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [container, insets.bottom]);

  return overlap;
}

/**
 * The scrolling body of a Screen. Fields inside it scroll into view when
 * focused, and again once the keyboard has taken its room.
 */
export function KeyboardAwareScroll({
  children,
  contentStyle,
}: {
  children: ReactNode;
  contentStyle: StyleProp<ViewStyle>;
}) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const content = useRef<ViewHandle>(null);
  const focused = useRef<ViewHandle | null>(null);
  const scrollY = useRef(0);
  const viewport = useRef(0);

  const ensureVisible = useCallback(() => {
    const field = focused.current;
    const inner = content.current;
    if (field === null || inner === null || viewport.current === 0) return;
    field.measureLayout(
      inner,
      (_x, y, _width, height) => {
        const top = scrollY.current;
        const bottom = top + viewport.current;
        let target: number | null = null;
        if (y - FIELD_MARGIN < top) target = y - FIELD_MARGIN;
        else if (y + height + FIELD_MARGIN > bottom) target = y + height + FIELD_MARGIN - viewport.current;
        if (target !== null) scroll.current?.scrollTo({ y: Math.max(0, target), animated: true });
      },
      () => {},
    );
  }, []);

  const reveal = useCallback(
    (field: ViewHandle | null) => {
      focused.current = field;
      // After the keyboard has opened the viewport is shorter: onLayout runs ensureVisible again.
      requestAnimationFrame(ensureVisible);
    },
    [ensureVisible],
  );

  useEffect(() => {
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => {
      focused.current = null;
    });
    return () => hide.remove();
  }, []);

  const onLayout = (event: LayoutChangeEvent) => {
    viewport.current = event.nativeEvent.layout.height;
    requestAnimationFrame(ensureVisible);
  };
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = event.nativeEvent.contentOffset.y;
  };

  return (
    <RevealContext.Provider value={reveal}>
      <ScrollView
        ref={scroll}
        onLayout={onLayout}
        onScroll={onScroll}
        scrollEventThrottle={32}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="none"
        contentContainerStyle={{ flexGrow: 1 }}
      >
        <View ref={content} collapsable={false} style={contentStyle}>
          {children}
        </View>
      </ScrollView>
    </RevealContext.Provider>
  );
}
