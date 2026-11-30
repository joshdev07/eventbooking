import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import qrcode from 'qrcode-generator';

/**
 * QR code drawn as one SVG path (one element for all dark modules, so it stays fast).
 * Always black on white with a quiet zone, regardless of the event theme: scanners need contrast.
 */
export function QrCode({ value, size = 240, label }: { value: string; size?: number; label: string }) {
  const { path, count } = useMemo(() => {
    const qr = qrcode(0, 'M'); // type 0 = smallest version that fits
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
      }
    }
    return { path: d, count: n };
  }, [value]);

  const quiet = 4;
  const total = count + quiet * 2;
  return (
    <View accessible role="img" accessibilityLabel={label} style={{ alignSelf: 'center', backgroundColor: '#FFFFFF', padding: 0 }}>
      <Svg width={size} height={size} viewBox={`${-quiet} ${-quiet} ${total} ${total}`}>
        <Rect x={-quiet} y={-quiet} width={total} height={total} fill="#FFFFFF" />
        <Path d={path} fill="#000000" />
      </Svg>
    </View>
  );
}
