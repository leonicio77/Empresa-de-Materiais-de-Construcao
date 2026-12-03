export { DynamicForm } from './components/DynamicForm';
export { SubmitError } from './components/SubmitError';
export type { FieldErrors, MensagensErro } from './components/SubmitError';
export type { DynamicFormProps, ExtrasEnvio } from './components/DynamicForm';
export { resolverRotulos } from './components/rotulos';
export type { Rotulos } from './components/rotulos';

export { fieldRegistry } from './registry/fieldRegistry';
export { QRCodeField } from './components/fields/QRCodeField';
export { fieldClassName, useFieldId } from './components/fields/fieldProps';
export { buscarOpcoesPadrao } from './components/fields/opcoes';
export type { FieldComponent, FieldComponentProps } from './registry/fieldRegistry';

export { buildZodSchema } from './validation/buildZodSchema';

export type {
  BuscarOpcoes,
  EtapaSchema,
  FieldOption,
  FiltroOpcoes,
  RespostaOpcoes,
  FieldSchema,
  FKConfig,
  FormMode,
  FormSchema,
  MostrarSe,
  NestedSchema,
  NoFormula,
  SubmitPayload,
} from './types/schema';
