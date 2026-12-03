export function Busca({
  id,
  valor,
  rotulo,
  onChange,
  lerQR,
}: {
  id: string;
  valor: string;
  rotulo: string;
  onChange: (valor: string) => void;
  /** Leitor de QR Code de quem embute: o texto lido vira a busca. */
  lerQR?: () => Promise<string | null>;
}) {
  async function buscarPorQR() {
    const texto = (await lerQR?.())?.trim();
    if (texto) onChange(texto);
  }

  return (
    <div className="pci-exibicao-busca">
      <label htmlFor={id} className="pci-exibicao-sr">
        {rotulo}
      </label>
      <input
        id={id}
        type="search"
        className="pci-exibicao-entrada"
        placeholder="Buscar…"
        value={valor}
        onChange={(e) => onChange(e.target.value)}
      />
      {lerQR && (
        <button
          type="button"
          className="pci-exibicao-botao pci-exibicao-qr"
          aria-label="Buscar lendo QR Code"
          title="Buscar lendo QR Code"
          onClick={buscarPorQR}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
            <path
              fill="currentColor"
              d="M3 3h8v8H3zm2 2v4h4V5zm8-2h8v8h-8zm2 2v4h4V5zM3 13h8v8H3zm2 2v4h4v-4zm8-2h3v3h-3zm5 0h3v3h-3zm-5 5h3v3h-3zm5 0h3v3h-3z"
            />
          </svg>
        </button>
      )}
    </div>
  );
}
