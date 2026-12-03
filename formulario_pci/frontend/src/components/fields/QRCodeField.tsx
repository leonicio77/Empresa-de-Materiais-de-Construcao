import { Controller, useFormContext } from 'react-hook-form';
import { abrirLeitorQRCode } from '@pci/leitor-qrcode';
import type { FieldComponentProps } from '../../registry/fieldRegistry';
import { fieldClassName, useFieldId, useFieldError } from './fieldProps';

/**
 * Texto editável com um botão que abre o leitor de QR Code (qrcode_pci).
 * config.readOnly: só leitura, sem botão. config.disabled: tudo desabilitado.
 * O CSS do modal é opcional: @pci/formulario-dinamico/qrcode.css.
 */
export function QRCodeField({ field }: FieldComponentProps) {
  const id = useFieldId(field.name);
  const {
    control,
  } = useFormContext();
  const error = useFieldError(field.name);
  const readOnly = field.config.readOnly === true;
  const disabled = field.config.disabled === true;

  return (
    <div className={fieldClassName(field, 'pci-field-qrcode')}>
      <label htmlFor={id}>{field.label}</label>
      <Controller
        name={field.name}
        control={control}
        render={({ field: { onChange, onBlur, value, ref } }) => (
          <div className="pci-qrcode-entrada">
            <input
              id={id}
              type="text"
              value={value ?? ''}
              onChange={(e) => onChange(e.target.value)}
              onBlur={onBlur}
              ref={ref}
              readOnly={readOnly}
              disabled={disabled}
            />
            {!readOnly && (
              <button
                type="button"
                className="pci-qrcode-escanear"
                aria-label="Escanear QR Code"
                title="Escanear QR Code"
                disabled={disabled}
                onClick={async () => {
                  const texto = await abrirLeitorQRCode();
                  if (texto !== null) onChange(texto);
                }}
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
        )}
      />
      {error && <span role="alert" className="pci-field-error">{error}</span>}
    </div>
  );
}
