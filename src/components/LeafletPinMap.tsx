// v3 - Satellite-only Leaflet pin map (Esri World Imagery + Labels overlay)
import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPin } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

export const ARIFWALA_DEFAULT_CENTER: [number, number] = [30.2906, 73.0652];
export const ARIFWALA_DEFAULT_ZOOM = 15;

interface LeafletPinMapProps {
  lat?: number;
  lng?: number;
  onChange: (lat: number, lng: number) => void;
  resizeTrigger?: number;
}

const SATELLITE_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const SATELLITE_LABELS_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';

const greenPinIcon = L.divIcon({
  className: 'custom-tokra-pin',
  html: `<div style="width:34px;height:34px;display:flex;align-items:center;justify-content:center;transform:translate(-17px,-34px);">
    <svg width="34" height="34" viewBox="0 0 24 24" fill="#1B7F4B" stroke="#ffffff" stroke-width="2">
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/>
      <circle cx="12" cy="10" r="3" fill="#ffffff"/>
    </svg>
  </div>`,
  iconSize: [34, 34],
  iconAnchor: [17, 34],
});

export const LeafletPinMap: React.FC<LeafletPinMapProps> = ({
  lat = ARIFWALA_DEFAULT_CENTER[0],
  lng = ARIFWALA_DEFAULT_CENTER[1],
  onChange,
  resizeTrigger = 0,
}) => {
  const safeLat = Number.isFinite(lat) ? lat : ARIFWALA_DEFAULT_CENTER[0];
  const safeLng = Number.isFinite(lng) ? lng : ARIFWALA_DEFAULT_CENTER[1];
  const { lang } = useLanguage();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const scheduleInvalidateSize = (map: L.Map): (() => void) => {
    const rafId = window.requestAnimationFrame(() => {
      map.invalidateSize({ pan: false });
    });
    const t1 = window.setTimeout(() => map.invalidateSize({ pan: false }), 120);
    const t2 = window.setTimeout(() => map.invalidateSize({ pan: false }), 350);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [safeLat, safeLng],
      zoom: ARIFWALA_DEFAULT_ZOOM,
      maxZoom: 19,
      zoomControl: true,
    });

    const satelliteLayer = L.tileLayer(SATELLITE_TILE_URL, {
      attribution: 'Tiles &copy; Esri &mdash; Esri, Maxar, Earthstar Geographics',
      maxZoom: 19,
      maxNativeZoom: 18,
      zIndex: 1,
    });

    const satelliteLabelsLayer = L.tileLayer(SATELLITE_LABELS_TILE_URL, {
      attribution: 'Labels &copy; Esri',
      maxZoom: 19,
      maxNativeZoom: 18,
      zIndex: 2,
    });

    satelliteLayer.addTo(map);
    satelliteLabelsLayer.addTo(map);

    const marker = L.marker([safeLat, safeLng], {
      draggable: true,
      icon: greenPinIcon,
    }).addTo(map);

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      onChangeRef.current(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      marker.setLatLng(e.latlng);
      onChangeRef.current(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)));
    });

    mapRef.current = map;
    markerRef.current = marker;

    const cleanupScheduled = scheduleInvalidateSize(map);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      observer = new ResizeObserver(() => {
        map.invalidateSize({ pan: false });
      });
      observer.observe(containerRef.current);
    }

    return () => {
      cleanupScheduled();
      observer?.disconnect();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // Initialize map once; external lat/lng updates handled below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;

    const cur = marker.getLatLng();
    if (Math.abs(cur.lat - safeLat) > 0.00001 || Math.abs(cur.lng - safeLng) > 0.00001) {
      marker.setLatLng([safeLat, safeLng]);
      map.setView([safeLat, safeLng], Math.max(map.getZoom(), 17));
    }
    return scheduleInvalidateSize(map);
  }, [safeLat, safeLng]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || resizeTrigger === 0) return;
    return scheduleInvalidateSize(map);
  }, [resizeTrigger]);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px] text-[#5C665F]">
        <span className="font-semibold text-[#1A201C] flex items-center gap-1">
          <MapPin className="w-3.5 h-3.5 text-[#1B7F4B]" />
          <span>{lang === 'ur' ? 'سیٹلائٹ میپ پن' : 'Satellite Map Pin'}</span>
        </span>
        <span className="font-mono tabular-nums">
          {safeLat.toFixed(4)}, {safeLng.toFixed(4)}
        </span>
      </div>

      <div
        dir="ltr"
        data-testid="satellite-pin-map"
        className="relative w-full h-36 rounded-xl border border-stone-200 overflow-hidden bg-stone-900"
      >
        <div ref={containerRef} className="w-full h-full" />
        <div className="pointer-events-none absolute top-2 right-2 z-[400] rounded-md bg-black/65 text-white text-[10px] font-semibold tracking-wide px-2 py-0.5 backdrop-blur-sm">
          {lang === 'ur' ? 'سیٹلائٹ' : 'Satellite'}
        </div>
      </div>

      <p className="text-[11px] text-[#5C665F] truncate">
        {lang === 'ur'
          ? 'نقشے پر ٹیپ کریں یا پن گھما کر گھر کا مقام سیٹ کریں۔'
          : 'Tap map or drag pin to mark your house gate.'}
      </p>
    </div>
  );
};

export default LeafletPinMap;
