// v2
import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPin } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

interface LeafletPinMapProps {
  lat: number;
  lng: number;
  onChange: (lat: number, lng: number) => void;
  resizeTrigger?: number;
}

type MapLayerMode = 'satellite' | 'street';

const SATELLITE_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const SATELLITE_LABELS_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
const STREET_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

const greenPinIcon = L.divIcon({
  className: 'custom-sabzi-pin',
  html: `<div style="width:32px;height:32px;display:flex;align-items:center;justify-content:center;transform:translate(-16px,-32px);">
    <svg width="32" height="32" viewBox="0 0 24 24" fill="#15803d" stroke="#ffffff" stroke-width="2">
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/>
      <circle cx="12" cy="10" r="3" fill="#ffffff"/>
    </svg>
  </div>`,
  iconSize: [32, 32],
  iconAnchor: [16, 32],
});

export const LeafletPinMap: React.FC<LeafletPinMapProps> = ({ lat, lng, onChange, resizeTrigger = 0 }) => {
  const { t } = useLanguage();
  const [mapLayer, setMapLayer] = useState<MapLayerMode>('satellite');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const satelliteLayerRef = useRef<L.TileLayer | null>(null);
  const satelliteLabelsLayerRef = useRef<L.TileLayer | null>(null);
  const streetLayerRef = useRef<L.TileLayer | null>(null);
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
      center: [lat, lng],
      zoom: 18,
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

    const streetLayer = L.tileLayer(STREET_TILE_URL, {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
      maxNativeZoom: 19,
    });

    satelliteLayer.addTo(map);
    satelliteLabelsLayer.addTo(map);

    const marker = L.marker([lat, lng], {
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
    satelliteLayerRef.current = satelliteLayer;
    satelliteLabelsLayerRef.current = satelliteLabelsLayer;
    streetLayerRef.current = streetLayer;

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
      satelliteLayerRef.current = null;
      satelliteLabelsLayerRef.current = null;
      streetLayerRef.current = null;
    };
    // Initialize map once; external lat/lng and layer updates handled below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const sat = satelliteLayerRef.current;
    const satLabels = satelliteLabelsLayerRef.current;
    const osm = streetLayerRef.current;
    if (!map || !sat || !satLabels || !osm) return;

    if (mapLayer === 'satellite') {
      if (map.hasLayer(osm)) map.removeLayer(osm);
      if (!map.hasLayer(sat)) sat.addTo(map);
      if (!map.hasLayer(satLabels)) satLabels.addTo(map);
    } else {
      if (map.hasLayer(satLabels)) map.removeLayer(satLabels);
      if (map.hasLayer(sat)) map.removeLayer(sat);
      if (!map.hasLayer(osm)) osm.addTo(map);
    }
    map.invalidateSize({ pan: false });
  }, [mapLayer]);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;

    const cur = marker.getLatLng();
    if (Math.abs(cur.lat - lat) > 0.00001 || Math.abs(cur.lng - lng) > 0.00001) {
      marker.setLatLng([lat, lng]);
      map.setView([lat, lng], Math.max(map.getZoom(), 18));
    }
    return scheduleInvalidateSize(map);
  }, [lat, lng]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || resizeTrigger === 0) return;
    return scheduleInvalidateSize(map);
  }, [resizeTrigger]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs text-[#5C665F]">
        <span className="font-semibold text-[#1A201C] flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-[#15803d]" />
          <span>{t.pinLocation}</span>
        </span>
        <span className="font-mono tabular-nums">
          {lat.toFixed(4)}, {lng.toFixed(4)}
        </span>
      </div>

      <div
        dir="ltr"
        className="relative w-full h-52 sm:h-56 rounded-2xl border border-stone-200 overflow-hidden bg-stone-200"
      >
        <div ref={containerRef} className="w-full h-full" />

        <div
          role="group"
          aria-label="Map layer switcher"
          className="absolute top-2.5 right-2.5 z-20 inline-flex items-center rounded-xl bg-white/95 backdrop-blur-sm p-0.5 shadow-md border border-stone-200"
        >
          <button
            type="button"
            onClick={() => setMapLayer('satellite')}
            aria-pressed={mapLayer === 'satellite'}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
              mapLayer === 'satellite'
                ? 'bg-[#15803d] text-white'
                : 'text-[#1A201C] hover:bg-stone-100'
            }`}
          >
            Satellite
          </button>
          <span className="text-stone-300 text-[10px] px-0.5 select-none" aria-hidden="true">
            |
          </span>
          <button
            type="button"
            onClick={() => setMapLayer('street')}
            aria-pressed={mapLayer === 'street'}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
              mapLayer === 'street'
                ? 'bg-[#15803d] text-white'
                : 'text-[#1A201C] hover:bg-stone-100'
            }`}
          >
            Street
          </button>
        </div>
      </div>

      <p className="text-xs text-[#5C665F]">{t.dragPinHint}</p>
    </div>
  );
};

export default LeafletPinMap;
