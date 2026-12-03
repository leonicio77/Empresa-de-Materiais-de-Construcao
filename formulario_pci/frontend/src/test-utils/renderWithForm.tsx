import type { ReactNode } from 'react';
import { FormProvider, useForm, type UseFormReturn } from 'react-hook-form';
import { render } from '@testing-library/react';

export function renderWithForm(
  renderField: (methods: UseFormReturn) => ReactNode,
  options?: { defaultValues?: Record<string, unknown> }
) {
  let formMethods!: UseFormReturn;

  function Wrapper() {
    const methods = useForm({ defaultValues: options?.defaultValues });
    formMethods = methods;
    return <FormProvider {...methods}>{renderField(methods)}</FormProvider>;
  }

  const utils = render(<Wrapper />);

  return { ...utils, getMethods: () => formMethods };
}
