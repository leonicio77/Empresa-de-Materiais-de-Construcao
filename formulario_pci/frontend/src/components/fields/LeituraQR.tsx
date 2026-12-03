import { useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { abrirLeitorQRCode } from '@pci/leitor-qrcode';
import type { FieldSchema } from '../../types/schema';
import { useBuscarOpcoes } from './opcoes';

/** Ícone de QR Code (o mesmo do QRCodeField). */
export function IconeQR() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M3 3h8v8H3zm2 2v4h4V5zm8-2h8v8h-8zm2 2v4h4V5zM3 13h8v8H3zm2 2v4h4v-4zm8-2h3v3h-3zm5 0h3v3h-3zm-5 5h3v3h-3zm5 0h3v3h-3z"
      />
    </svg>
  );
}

/** O campo de escolha (FK de valor único) tem o botão de ler QR? */
export const temLeituraQR = (field: FieldSchema) => field.config.qrcode === true && Boolean(field.fk);

/**
 * Ler um QR para escolher o registro de um campo FK (`config.qrcode`): o texto
 * lido vira a busca do campo (a mesma do picker, que offline usa as opções
 * salvas). Um resultado é escolhido; vários ou nenhum viram aviso.
 */
export function LeituraQR({ field }: { field: FieldSchema }) {
  const buscar = useBuscarOpcoes();
  const { setValue } = useFormContext();
  const [aviso, setAviso] = useState<string | null>(null);
  const [lendo, setLendo] = useState(false);

  async function ler() {
    setAviso(null);
    const texto = (await abrirLeitorQRCode())?.trim();
    if (!texto) return;
    setLendo(true);
    try {
      const { opcoes } = await buscar(field, { busca: texto });
      if (opcoes.length === 1) {
        setValue(field.name, String(opcoes[0]!.value), { shouldDirty: true, shouldValidate: true });
      } else if (opcoes.length > 1) {
        setAviso(`${opcoes.length} opções para "${texto}": escolha na lista.`);
      } else {
        setAviso(`Nada encontrado para "${texto}".`);
      }
    } catch {
      setAviso('Erro ao buscar o código lido.');
    } finally {
      setLendo(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="pci-qrcode-escanear"
        aria-label="Ler QR Code"
        title="Ler QR Code"
        disabled={lendo || field.config.disabled === true}
        onClick={ler}
      >
        <IconeQR />
      </button>
      {aviso && <span role="status" className="pci-field-ajuda">{aviso}</span>}
    </>
  );
}
