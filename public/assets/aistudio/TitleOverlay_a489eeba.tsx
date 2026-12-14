import React from 'react';

interface TitleOverlayProps {
  onStart: () => void;
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({ onStart }) => {
  return (
    <div
      className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-6 md:p-12"
      style={{
        background:
          'linear-gradient(90deg, rgba(9, 13, 19, 0.92) 0%, rgba(9, 13, 19, 0.72) 42%, rgba(9, 13, 19, 0.14) 76%, rgba(9, 13, 19, 0.05) 100%)',
      }}
    >
      {/* Top quiet location line */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs tracking-wide text-[#f4f1ea]/75 font-medium">
          <span>Caldas, Antioquia</span>
          <span aria-hidden="true">·</span>
          <span>Sur del Valle de Aburrá</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-num">1.752 m s. n. m.</span>
        </div>
      </div>

      {/* Left-third Title Lockup & Primary CTA over calm scrim */}
      <div className="max-w-lg my-auto">
        <svg
          viewBox="0 0 460 132"
          className="w-full max-w-[430px] h-auto mb-4"
          role="img"
          aria-label="Caldas: Zona Sur"
        >
          {/* Mountain & Highway Crest Emblem */}
          <path
            d="M8 104 L44 38 L68 74 L94 26 L128 104 Z"
            fill="none"
            stroke="#f59e0b"
            strokeWidth="3.5"
            strokeLinejoin="round"
          />
          <path d="M24 104 L114 104" stroke="#f4f1ea" strokeWidth="2.5" strokeOpacity="0.45" />
          <path d="M56 104 L74 68 L90 104" fill="#f59e0b" fillOpacity="0.18" />

          {/* Display Title Typography */}
          <text
            x="146"
            y="62"
            fill="#f4f1ea"
            fontFamily="Barlow Condensed, sans-serif"
            fontWeight="800"
            fontSize="54"
            letterSpacing="1.5"
          >
            CALDAS
          </text>
          <rect x="148" y="74" width="292" height="32" rx="3" fill="#f59e0b" />
          <text
            x="160"
            y="97"
            fill="#0b0f14"
            fontFamily="Barlow Condensed, sans-serif"
            fontWeight="800"
            fontSize="21"
            letterSpacing="2.2"
          >
            ZONA SUR · MUNDO ABIERTO
          </text>
        </svg>

        <p className="text-sm md:text-base text-[#f4f1ea]/85 leading-relaxed mb-7 max-w-md">
          Recorre las calles y lomas reales de Caldas en tercera persona 3D. Conduce a toda velocidad,
          marca destinos en el mapa GPS, evade hasta 6 estrellas policiales y vive el clima del valle.
        </p>

        <div className="flex flex-wrap items-center gap-4 pointer-events-auto">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStart();
            }}
            className="px-8 py-3.5 bg-amber-500 hover:bg-amber-400 active:translate-y-0.5 text-[#0b0f14] font-display text-2xl font-extrabold tracking-wide rounded transition-all cursor-pointer shadow-lg whitespace-nowrap"
          >
            Jugar ahora
          </button>
          <span className="text-xs text-[#f4f1ea]/65">Pulsa Enter o Espacio para iniciar</span>
        </div>
      </div>

      {/* Single flat bottom control hint line (clear of bottom attribution) */}
      <div className="mb-6 flex flex-wrap items-center gap-2.5 text-xs text-[#f4f1ea]/80">
        <span>WASD / Flechas Mover</span>
        <span aria-hidden="true">·</span>
        <span>Arrastrar Mirar</span>
        <span aria-hidden="true">·</span>
        <span>F Robar / Subir</span>
        <span aria-hidden="true">·</span>
        <span>G Mapa GPS</span>
        <span aria-hidden="true">·</span>
        <span>E Misión</span>
        <span aria-hidden="true">·</span>
        <span>V Cámara</span>
        <span aria-hidden="true">·</span>
        <span>C Clima</span>
        <span aria-hidden="true">·</span>
        <span>Espacio Freno o Sprint</span>
      </div>
    </div>
  );
};
