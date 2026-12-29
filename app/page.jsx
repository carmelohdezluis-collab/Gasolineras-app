"use client";

import { useState, useMemo, useEffect, useRef, Fragment } from "react";
import { Navigation, Star, Map, MapPin, List, Calculator, Fuel } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";

const WORKER_URL =
  process.env.NEXT_PUBLIC_FUEL_API_URL ||
  "https://energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/";

const FUEL_FIELDS = [
  { value: "Precio Gasolina 95 E5", label: "95 E5" },
  { value: "Precio Gasolina 95 E10", label: "Gasolina 95 E10" },
  { value: "Precio Gasolina 95 E5 Premium", label: "Gasolina 95 Premium" },
  { value: "Precio Gasolina 98 E5", label: "Gasolina 98 E5" },
  { value: "Precio Gasolina 98 E10", label: "Gasolina 98 E10" },
  { value: "Precio Gasoleo A", label: "Gasóleo A" },
  { value: "Precio Gasoleo B", label: "Gasóleo B" },
  { value: "Precio Gasoleo Premium", label: "Gasóleo Premium" },
];

const TIERS = [5, 10, 15, 25, 50, Infinity];

function parsePrice(station, fuelType) {
  const raw = station?.[fuelType];
  if (raw === undefined || raw === null) return null;
  const num = parseFloat(String(raw).replace(",", "."));
  return Number.isFinite(num) && num > 0 ? num : null;
}

function getCoords(station) {
  const lat = parseFloat(String(station?.Latitud || "").replace(",", "."));
  const lng = parseFloat(String(station?.["Longitud (WGS84)"] || "").replace(",", "."));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

export default function Home() {
  const [search, setSearch] = useState("");
  const [stations, setStations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [userLocation, setUserLocation] = useState(null);
  const [fuelType, setFuelType] = useState("Precio Gasolina 95 E5");
  const [favorites, setFavorites] = useState([]);
  const [view, setView] = useState("list");
  const [radius, setRadius] = useState(15);
  const [sortMode, setSortMode] = useState("price");
  const [calcLiters, setCalcLiters] = useState(50);
  const [calcFreq, setCalcFreq] = useState(2);

  const mapRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markersRef = useRef([]);
  const leafletRef = useRef(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("fav_stations");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setFavorites(parsed);
      }
    } catch {
      setFavorites([]);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    fetch(WORKER_URL, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        const list = Array.isArray(data) ? data : data?.ListaEESSPrecio || [];
        setStations(list);
        setErrorMsg("");
      })
      .catch(() => {
        setErrorMsg("No se pudieron cargar los precios. Revisa tu conexión o el Worker.");
      })
      .finally(() => {
        clearTimeout(timeout);
        setLoading(false);
      });

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.L) {
      leafletRef.current = window.L;
      return;
    }

    if (!document.getElementById("leaflet-css")) {
      const link = document.createElement("link");
      link.id = "leaflet-css";
      link.rel = "stylesheet";
      link.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css";
      document.head.appendChild(link);
    }

    if (!document.getElementById("leaflet-js")) {
      const script = document.createElement("script");
      script.id = "leaflet-js";
      script.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js";
      script.async = true;
      script.onload = () => {
        leafletRef.current = window.L;
      };
      document.head.appendChild(script);
    }
  }, []);

  const getDistance = (s) => {
    if (!userLocation) return null;
    const coords = getCoords(s);
    if (!coords) return null;
    const R = 6371;
    const dLat = ((coords.lat - userLocation.lat) * Math.PI) / 180;
    const dLng = ((coords.lng - userLocation.lng) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((userLocation.lat * Math.PI) / 180) *
        Math.cos((coords.lat * Math.PI) / 180) *
        Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  const filteredStations = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = stations;

    if (q) {
      list = list.filter(
        (s) =>
          s.Municipio?.toLowerCase().includes(q) ||
          s["Rótulo"]?.toLowerCase().includes(q)
      );
    }

    const withData = list
      .map((s) => ({
        s,
        price: parsePrice(s, fuelType),
        dist: getDistance(s),
      }))
      .filter((x) => x.price !== null);

    withData.sort((a, b) => {
      if (userLocation) {
        const dA = a.dist ?? 9999;
        const dB = b.dist ?? 9999;
        if (sortMode === "near") return dA - dB || a.price - b.price;
        const inA = radius === 0 || dA <= radius;
        const inB = radius === 0 || dB <= radius;
        if (inA !== inB) return inA ? -1 : 1;
        if (!inA && !inB) return dA - dB;
      }
      return a.price - b.price;
    });

    return withData.slice(0, 200).map((x) => x.s);
  }, [search, stations, userLocation, fuelType, radius, sortMode]);

  const tierOf = (d) => (d === null ? -1 : TIERS.findIndex((t) => d <= t));
  const tierLabel = (t) =>
    t === 0
      ? "A MENOS DE 5 KM"
      : t === TIERS.length - 1
      ? `A MÁS DE ${TIERS[t - 1]} KM`
      : `DE ${TIERS[t - 1]} A ${TIERS[t]} KM`;

  const cheapestByTier = useMemo(() => {
    const best = {};
    filteredStations.forEach((s) => {
      const price = parsePrice(s, fuelType);
      if (price === null) return;
      const t = tierOf(getDistance(s));
      if (t < 0) return;
      if (!(t in best) || price < best[t].price) {
        best[t] = { id: s.IDEESS, price };
      }
    });
    return best;
  }, [filteredStations, userLocation, fuelType]);

  useEffect(() => {
    if (view !== "map") return;

    const mountMap = () => {
      const L = leafletRef.current || window.L;
      if (!mapRef.current || !L) return false;

      const center = userLocation
        ? [userLocation.lat, userLocation.lng]
        : [40.416775, -3.70379];

      if (!mapInstanceRef.current) {
        mapInstanceRef.current = L.map(mapRef.current).setView(
          center,
          userLocation ? 12 : 6
        );
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "© OpenStreetMap",
        }).addTo(mapInstanceRef.current);
      } else {
        mapInstanceRef.current.setView(center, userLocation ? 12 : 6);
        setTimeout(() => mapInstanceRef.current?.invalidateSize(), 100);
      }

      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];

      const prices = filteredStations
        .map((s) => parsePrice(s, fuelType))
        .filter((p) => p !== null);
      const minP = prices.length ? Math.min(...prices) : 0;
      const maxP = prices.length ? Math.max(...prices) : 1;

      filteredStations.slice(0, 100).forEach((s) => {
        const coords = getCoords(s);
        if (!coords) return;

        const price = parsePrice(s, fuelType);
        const ratio = price !== null ? (price - minP) / (maxP - minP || 1) : 0.5;
        const r = Math.round(ratio * 200);
        const g = Math.round((1 - ratio) * 180);
        const color = `rgb(${r},${g},40)`;

        const icon = L.divIcon({
          html: `<div style="background:${color};color:white;font-size:10px;font-weight:bold;padding:3px 6px;border-radius:8px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.3)">${
            price !== null ? `${price.toFixed(3)}€` : "?"
          }</div>`,
          className: "",
          iconAnchor: [20, 10],
        });

        const marker = L.marker([coords.lat, coords.lng], { icon })
          .addTo(mapInstanceRef.current)
          .bindPopup(
            `<b>${s["Rótulo"] || "Estación"}</b><br>${s.Municipio || ""}<br><a href="https://www.google.com/maps/dir/?api=1&destination=${coords.lat},${coords.lng}" target="_blank" rel="noreferrer">🗺 Ir ahora</a>`
          );
        markersRef.current.push(marker);
      });

      return true;
    };

    if (mountMap()) return;
    const interval = setInterval(() => {
      if (mountMap()) clearInterval(interval);
    }, 200);
    return () => clearInterval(interval);
  }, [view, filteredStations, userLocation, fuelType]);

  const toggleFav = (id) => {
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id];
      try {
        localStorage.setItem("fav_stations", JSON.stringify(next));
      } catch {
        // Ignorar errores de cuota en WebView
      }
      return next;
    });
  };

  const favStations = useMemo(
    () => stations.filter((s) => favorites.includes(s.IDEESS)),
    [stations, favorites]
  );

  const prices = filteredStations
    .map((s) => parsePrice(s, fuelType))
    .filter((p) => p !== null);
  const minPrice = prices.length ? Math.min(...prices) : null;
  const maxPrice = prices.length ? Math.max(...prices) : null;
  const avgPrice = prices.length
    ? prices.reduce((a, b) => a + b, 0) / prices.length
    : null;

  const savingsVsMax =
    maxPrice !== null && minPrice !== null
      ? ((maxPrice - minPrice) * calcLiters * calcFreq * 12).toFixed(2)
      : null;
  const savingsVsAvg =
    avgPrice !== null && minPrice !== null
      ? ((avgPrice - minPrice) * calcLiters * calcFreq * 12).toFixed(2)
      : null;
  const cheapestStation = filteredStations.find(
    (s) => parsePrice(s, fuelType) === minPrice
  );

  const updateLocation = async () => {
    try {
      if (Capacitor.isNativePlatform()) {
        const perm = await Geolocation.requestPermissions();
        if (perm.location !== "granted" && perm.coarseLocation !== "granted") {
          alert("Concede el permiso de ubicación en los ajustes del iPhone.");
          return;
        }
        const pos = await Geolocation.getCurrentPosition({
          enableHighAccuracy: true,
          timeout: 10000,
        });
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        return;
      }

      if (!navigator.geolocation) {
        alert("La geolocalización no está disponible en este dispositivo.");
        return;
      }

      navigator.geolocation.getCurrentPosition(
        (pos) =>
          setUserLocation({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          }),
        () => alert("Activa la ubicación en los ajustes del navegador.")
      );
    } catch {
      alert("No se pudo obtener tu ubicación.");
    }
  };

  const fuelLabel =
    FUEL_FIELDS.find((f) => f.value === fuelType)?.label || "Gasolina 95 E5";

  return (
    <div style={{ fontFamily: "'Segoe UI', sans-serif", minHeight: "100vh", background: "#f0f4f8", paddingBottom: 80 }}>
      <div style={{ background: "linear-gradient(135deg, #0ea5e9 0%, #0369a1 100%)", padding: "20px 16px 16px", color: "white" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 4 }}>
          <Fuel size={22} />
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 900, letterSpacing: 1 }}>AHORRA GASOLINA</h1>
        </div>
        {avgPrice !== null && (
          <p style={{ margin: 0, textAlign: "center", fontSize: 12, opacity: 0.85 }}>
            Media zona: <b>{avgPrice.toFixed(3)}€</b> · Mín: <b style={{ color: "#86efac" }}>{minPrice?.toFixed(3)}€</b> · Máx: <b style={{ color: "#fca5a5" }}>{maxPrice?.toFixed(3)}€</b>
          </p>
        )}
      </div>

      <div style={{ padding: "12px 16px", background: "white", borderBottom: "1px solid #e2e8f0", display: "flex", flexDirection: "column", gap: 10 }}>
        {!userLocation ? (
          <button
            onClick={updateLocation}
            style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "10px", background: "#0ea5e9", color: "white", border: "none", borderRadius: 10, fontWeight: 700, fontSize: 13, cursor: "pointer" }}
          >
            <Navigation size={16} /> ACTIVAR UBICACIÓN
          </button>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", gap: 8 }}>
              {[
                { id: "near", label: "📍 Más cerca primero" },
                { id: "price", label: "💶 Más barata en mi zona" },
              ].map((m) => (
                <button
                  key={m.id}
                  onClick={() => setSortMode(m.id)}
                  style={{ flex: 1, padding: "9px 4px", border: "none", borderRadius: 10, fontSize: 12, fontWeight: 700, cursor: "pointer", background: sortMode === m.id ? "#0ea5e9" : "#f1f5f9", color: sortMode === m.id ? "white" : "#64748b" }}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {sortMode === "price" && (
              <div style={{ display: "flex", gap: 6 }}>
                {[5, 10, 15, 25, 50, 0].map((r) => (
                  <button
                    key={r}
                    onClick={() => setRadius(r)}
                    style={{ flex: 1, padding: "8px 2px", border: "none", borderRadius: 10, fontSize: 12, fontWeight: 700, cursor: "pointer", background: radius === r ? "#16a34a" : "#f1f5f9", color: radius === r ? "white" : "#64748b" }}
                  >
                    {r === 0 ? "Todas" : `${r} km`}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <div style={{ display: "flex", gap: 8 }}>
          <input
            placeholder="Buscar municipio o marca..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: 1, padding: "10px 12px", border: "1px solid #e2e8f0", borderRadius: 10, fontSize: 14, outline: "none" }}
          />
          <select
            value={fuelType}
            onChange={(e) => setFuelType(e.target.value)}
            style={{ padding: "10px 8px", border: "1px solid #e2e8f0", borderRadius: 10, fontSize: 13, background: "white", cursor: "pointer" }}
          >
            {FUEL_FIELDS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div style={{ display: "flex", background: "white", borderBottom: "2px solid #e2e8f0" }}>
        {[
          { id: "list", icon: <List size={15} />, label: "Lista" },
          { id: "favs", icon: <Star size={15} />, label: `Favoritos${favorites.length ? ` (${favorites.length})` : ""}` },
          { id: "map", icon: <MapPin size={15} />, label: "Mapa" },
          { id: "calc", icon: <Calculator size={15} />, label: "Ahorro" },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setView(tab.id)}
            style={{
              flex: 1, padding: "10px 4px", border: "none", background: "transparent",
              borderBottom: view === tab.id ? "2px solid #0ea5e9" : "2px solid transparent",
              color: view === tab.id ? "#0ea5e9" : "#94a3b8",
              fontWeight: view === tab.id ? 700 : 500,
              fontSize: 12, cursor: "pointer",
              display: "flex", flexDirection: "column", alignItems: "center", gap: 3,
              marginBottom: -2,
            }}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      <div style={{ padding: "12px 16px" }}>
        {view === "list" && (
          loading ? (
            <div style={{ textAlign: "center", padding: 40, color: "#94a3b8" }}>Cargando estaciones...</div>
          ) : errorMsg ? (
            <div style={{ textAlign: "center", padding: 32, color: "#dc2626", fontSize: 13 }}>{errorMsg}</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {filteredStations.map((s, i) => {
                const coords = getCoords(s);
                const price = parsePrice(s, fuelType);
                const isFav = favorites.includes(s.IDEESS);
                const dist = getDistance(s);
                const tier = tierOf(dist);
                const isCheapest = userLocation
                  ? tier >= 0 && cheapestByTier[tier]?.id === s.IDEESS
                  : price !== null && price === minPrice;
                const badgeText = userLocation ? `MÁS BARATA ${tierLabel(tier)} 🏆` : "MÁS BARATA DE TU ZONA 🏆";
                const inside = dist !== null && (radius === 0 || dist <= radius);
                const prevDist = i > 0 ? getDistance(filteredStations[i - 1]) : null;
                const prevInside = prevDist !== null && (radius === 0 || prevDist <= radius);
                const showHeader = userLocation && sortMode === "price" && (i === 0 || inside !== prevInside);

                return (
                  <Fragment key={s.IDEESS || i}>
                    {showHeader && (
                      <p style={{ margin: "8px 0 0", fontSize: 12, fontWeight: 800, color: "#0369a1" }}>
                        {inside
                          ? radius === 0
                            ? "Todas · de más barata a más cara"
                            : `A menos de ${radius} km · de más barata a más cara`
                          : `Más lejos de ${radius} km · de más cerca a más lejos`}
                      </p>
                    )}
                    <div style={{ background: "white", borderRadius: 14, padding: "12px 14px", boxShadow: isCheapest ? "0 0 0 2px #22c55e" : "0 1px 4px rgba(0,0,0,0.07)", position: "relative" }}>
                      {isCheapest && (
                        <span style={{ position: "absolute", top: -8, left: 12, background: "#22c55e", color: "white", fontSize: 9, fontWeight: 800, padding: "2px 8px", borderRadius: 20 }}>
                          {badgeText}
                        </span>
                      )}
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <p style={{ margin: 0, fontWeight: 700, fontSize: 13, color: "#1e293b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s["Rótulo"]}</p>
                          <p style={{ margin: 0, fontSize: 11, color: "#94a3b8" }}>{s.Municipio}{dist !== null ? ` · ${dist.toFixed(1)} km` : ""}</p>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <div style={{ textAlign: "right" }}>
                            <p style={{ margin: 0, fontWeight: 900, fontSize: 20, color: isCheapest ? "#22c55e" : price === maxPrice ? "#ef4444" : "#0ea5e9" }}>
                              {price !== null ? `${price.toFixed(3)}€` : "N/A"}
                            </p>
                            {price !== null && avgPrice !== null && (
                              <p style={{ margin: 0, fontSize: 10, color: price < avgPrice ? "#22c55e" : "#ef4444", fontWeight: 600 }}>
                                {price < avgPrice ? `${((avgPrice - price) * 1000).toFixed(0)}‰ bajo media` : `${((price - avgPrice) * 1000).toFixed(0)}‰ sobre media`}
                              </p>
                            )}
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            <button
                              onClick={() => toggleFav(s.IDEESS)}
                              style={{ background: isFav ? "#fef3c7" : "#f8fafc", border: "none", borderRadius: 8, padding: 6, cursor: "pointer" }}
                            >
                              <Star size={16} fill={isFav ? "#f59e0b" : "none"} color={isFav ? "#f59e0b" : "#94a3b8"} />
                            </button>
                            {coords && (
                              <a
                                href={`https://www.google.com/maps/dir/?api=1&destination=${coords.lat},${coords.lng}`}
                                target="_blank"
                                rel="noreferrer"
                                style={{ background: "#0ea5e9", borderRadius: 8, padding: 6, display: "flex", alignItems: "center", justifyContent: "center" }}
                              >
                                <Navigation size={14} color="white" />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </Fragment>
                );
              })}
            </div>
          )
        )}

        {view === "favs" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {favStations.length === 0 ? (
              <div style={{ textAlign: "center", padding: 40, color: "#94a3b8" }}>
                <Star size={32} style={{ marginBottom: 8, opacity: 0.3 }} />
                <p>Aún no tienes favoritos.</p>
                <p style={{ fontSize: 12 }}>Pulsa ⭐ en cualquier estación.</p>
              </div>
            ) : (
              favStations.map((s, i) => {
                const coords = getCoords(s);
                const price = parsePrice(s, fuelType);
                const dist = getDistance(s);
                return (
                  <div key={s.IDEESS || i} style={{ background: "white", borderRadius: 14, padding: "12px 14px", boxShadow: "0 1px 4px rgba(0,0,0,0.07)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p style={{ margin: 0, fontWeight: 700, fontSize: 13, color: "#1e293b" }}>{s["Rótulo"]}</p>
                        <p style={{ margin: 0, fontSize: 11, color: "#94a3b8" }}>{s.Municipio}{dist !== null ? ` · ${dist.toFixed(1)} km` : ""}</p>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <p style={{ margin: 0, fontWeight: 900, fontSize: 20, color: "#0ea5e9" }}>
                          {price !== null ? `${price.toFixed(3)}€` : "N/A"}
                        </p>
                        <button onClick={() => toggleFav(s.IDEESS)} style={{ background: "#fef3c7", border: "none", borderRadius: 8, padding: 6, cursor: "pointer" }}>
                          <Star size={16} fill="#f59e0b" color="#f59e0b" />
                        </button>
                        {coords && (
                          <a href={`https://www.google.com/maps/dir/?api=1&destination=${coords.lat},${coords.lng}`} target="_blank" rel="noreferrer" style={{ background: "#0ea5e9", borderRadius: 8, padding: 6, display: "flex" }}>
                            <Navigation size={14} color="white" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {view === "map" && (
          <div>
            <p style={{ margin: "0 0 8px", fontSize: 11, color: "#64748b", textAlign: "center" }}>
              Verde = barato · Rojo = caro · Toca un pin para más info
            </p>
            <div ref={mapRef} style={{ width: "100%", height: 480, borderRadius: 14, overflow: "hidden", boxShadow: "0 2px 12px rgba(0,0,0,0.1)" }} />
          </div>
        )}

        {view === "calc" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ background: "white", borderRadius: 14, padding: 16, boxShadow: "0 1px 4px rgba(0,0,0,0.07)" }}>
              <h3 style={{ margin: "0 0 14px", fontSize: 15, fontWeight: 800, color: "#1e293b" }}>🧮 Calculadora de Ahorro Anual</h3>

              <label style={{ fontSize: 12, color: "#64748b", fontWeight: 600 }}>Litros por llenado</label>
              <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "6px 0 14px" }}>
                <input
                  type="range" min={10} max={100} value={calcLiters}
                  onChange={(e) => setCalcLiters(Number(e.target.value))}
                  style={{ flex: 1, accentColor: "#0ea5e9" }}
                />
                <span style={{ fontWeight: 700, fontSize: 16, color: "#0ea5e9", minWidth: 48, textAlign: "right" }}>{calcLiters}L</span>
              </div>

              <label style={{ fontSize: 12, color: "#64748b", fontWeight: 600 }}>Llenados al mes</label>
              <div style={{ display: "flex", gap: 8, margin: "6px 0 14px" }}>
                {[1, 2, 3, 4].map((n) => (
                  <button key={n} onClick={() => setCalcFreq(n)}
                    style={{ flex: 1, padding: "10px 0", border: "none", borderRadius: 10, background: calcFreq === n ? "#0ea5e9" : "#f1f5f9", color: calcFreq === n ? "white" : "#64748b", fontWeight: 700, fontSize: 14, cursor: "pointer" }}>
                    {n}x
                  </button>
                ))}
              </div>

              <div style={{ background: "#f0fdf4", border: "1px solid #86efac", borderRadius: 12, padding: 14 }}>
                <p style={{ margin: "0 0 4px", fontSize: 11, color: "#16a34a", fontWeight: 600 }}>COMBUSTIBLE: {fuelLabel}</p>
                {minPrice !== null && maxPrice !== null ? (
                  <>
                    <p style={{ margin: "0 0 8px", fontSize: 12, color: "#374151" }}>
                      Más barata: <b style={{ color: "#16a34a" }}>{minPrice.toFixed(3)}€/L</b> {cheapestStation ? `(${cheapestStation["Rótulo"]})` : ""}
                    </p>
                    <div style={{ display: "flex", gap: 10 }}>
                      <div style={{ flex: 1, background: "white", borderRadius: 10, padding: 12, textAlign: "center", border: "1px solid #bbf7d0" }}>
                        <p style={{ margin: 0, fontSize: 10, color: "#6b7280" }}>vs más cara</p>
                        <p style={{ margin: "4px 0 0", fontSize: 26, fontWeight: 900, color: "#16a34a" }}>{savingsVsMax}€</p>
                        <p style={{ margin: 0, fontSize: 10, color: "#6b7280" }}>al año</p>
                      </div>
                      <div style={{ flex: 1, background: "white", borderRadius: 10, padding: 12, textAlign: "center", border: "1px solid #bbf7d0" }}>
                        <p style={{ margin: 0, fontSize: 10, color: "#6b7280" }}>vs precio medio</p>
                        <p style={{ margin: "4px 0 0", fontSize: 26, fontWeight: 900, color: "#0ea5e9" }}>{savingsVsAvg}€</p>
                        <p style={{ margin: 0, fontSize: 10, color: "#6b7280" }}>al año</p>
                      </div>
                    </div>
                    <p style={{ margin: "10px 0 0", fontSize: 11, color: "#6b7280", textAlign: "center" }}>
                      Basado en {filteredStations.length} estaciones · {calcLiters}L × {calcFreq}x/mes
                    </p>
                  </>
                ) : (
                  <p style={{ color: "#6b7280", fontSize: 13 }}>Cargando datos de precios...</p>
                )}
              </div>
            </div>

            {avgPrice !== null && (
              <div style={{ background: "white", borderRadius: 14, padding: 16, boxShadow: "0 1px 4px rgba(0,0,0,0.07)" }}>
                <h3 style={{ margin: "0 0 12px", fontSize: 14, fontWeight: 800, color: "#1e293b" }}>Ahorro por estación vs precio medio</h3>
                {filteredStations.slice(0, 10).map((s, i) => {
                  const price = parsePrice(s, fuelType);
                  if (price === null) return null;
                  const annualSaving = ((avgPrice - price) * calcLiters * calcFreq * 12).toFixed(0);
                  const saving = Number(annualSaving);
                  return (
                    <div key={s.IDEESS || i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 0", borderBottom: "1px solid #f1f5f9" }}>
                      <div>
                        <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: "#1e293b" }}>{s["Rótulo"]}</p>
                        <p style={{ margin: 0, fontSize: 10, color: "#94a3b8" }}>{s.Municipio}</p>
                      </div>
                      <span style={{ fontWeight: 800, fontSize: 14, color: saving > 0 ? "#16a34a" : "#ef4444" }}>
                        {saving > 0 ? `+${annualSaving}€` : `${annualSaving}€`}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
