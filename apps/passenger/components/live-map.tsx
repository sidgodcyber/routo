/**
 * The live map in the passenger app: Leaflet with OpenStreetMap tiles inside a WebView
 * (D79). It runs in Expo Go, needs no map SDK key, and draws the same as the
 * family page on the web. Swapping the tiles or the map library later changes
 * only this file and the family page.
 */
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

export interface MapPin {
  lat: number;
  lng: number;
  label: string;
}

export interface LiveMapProps {
  car: { lat: number; lng: number } | null;
  trail: readonly [number, number][];
  pins: readonly MapPin[];
  height?: number;
}

/** Tiles; production needs a provider with a key (README "Before launch"). */
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const PAGE = `<!doctype html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>html,body,#map{height:100%;margin:0}.car{background:#10264A;border:3px solid #fff;border-radius:50%;box-shadow:0 0 0 2px #10264A}</style>
</head><body><div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var map = L.map('map', { zoomControl: false, attributionControl: true }).setView([28.9, 79.2], 8);
  L.tileLayer('${TILES}', { maxZoom: 18, referrerPolicy: 'origin', attribution: '&copy; OpenStreetMap' }).addTo(map);
  var trail = L.polyline([], { color: '#168C88', weight: 4 }).addTo(map);
  var car = null, pins = [], fitted = false;
  window.update = function (d) {
    trail.setLatLngs(d.trail);
    pins.forEach(function (p) { map.removeLayer(p); });
    pins = d.pins.map(function (p) { return L.circleMarker([p.lat, p.lng], { radius: 6, color: '#10264A', fillColor: '#fff', fillOpacity: 1 }).bindTooltip(p.label).addTo(map); });
    if (d.car) {
      var at = [d.car.lat, d.car.lng];
      if (car) car.setLatLng(at); else car = L.marker(at, { icon: L.divIcon({ className: 'car', iconSize: [18, 18] }) }).addTo(map);
    }
    if (!fitted) {
      var points = d.pins.map(function (p) { return [p.lat, p.lng]; }).concat(d.car ? [[d.car.lat, d.car.lng]] : []);
      if (points.length > 0) { map.fitBounds(points, { padding: [32, 32], maxZoom: 14 }); fitted = true; }
    } else if (d.car) {
      map.panTo([d.car.lat, d.car.lng]);
    }
  };
  window.ReactNativeWebView.postMessage('ready');
</script></body></html>`;

export function LiveMap({ car, trail, pins, height = 320 }: LiveMapProps) {
  // Only injectJavaScript is used; typing the ref by it avoids the WebView class generics.
  const web = useRef<{ injectJavaScript: (script: string) => void } | null>(null);
  const ready = useRef(false);
  const data = JSON.stringify({ car, trail, pins });

  useEffect(() => {
    if (ready.current) web.current?.injectJavaScript(`window.update(${data}); true;`);
  }, [data]);

  return (
    <View style={[styles.frame, { height }]} accessibilityLabel="Map showing where the car is">
      <WebView
        ref={(view) => {
          web.current = view;
        }}
        originWhitelist={['*']}
        // A real origin, so the tile server receives a referrer it accepts.
        source={{ html: PAGE, baseUrl: 'https://routo.in/' }}
        onMessage={(e) => {
          if (e.nativeEvent.data === 'ready') {
            ready.current = true;
            web.current?.injectJavaScript(`window.update(${data}); true;`);
          }
        }}
        javaScriptEnabled
        scrollEnabled={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: 16, overflow: 'hidden', backgroundColor: '#EAF4F3' },
});
