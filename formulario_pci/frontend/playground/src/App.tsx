import { DynamicForm, type FormSchema } from '@pci/formulario-dinamico';

const schema: FormSchema = {
  fields: [
    { name: 'nome', type: 'text', label: 'Nome', required: true, options: null, fk: null, config: {} },
    { name: 'email', type: 'email', label: 'E-mail', required: true, options: null, fk: null, config: {} },
    { name: 'telefone', type: 'telefone', label: 'Telefone', required: false, options: null, fk: null, config: {} },
    { name: 'cpf', type: 'cpf', label: 'CPF', required: true, options: null, fk: null, config: {} },
    { name: 'nascimento', type: 'data', label: 'Data de nascimento', required: false, options: null, fk: null, config: {} },
    { name: 'valor', type: 'preco', label: 'Valor', required: true, options: null, fk: null, config: {} },
    {
      name: 'categoria',
      type: 'picker',
      label: 'Categoria',
      required: true,
      options: [
        { label: 'Aluno', value: 'aluno' },
        { label: 'Professor', value: 'professor' },
      ],
      fk: null,
      config: {},
    },
    { name: 'aceita', type: 'checkbox', label: 'Aceito os termos', required: false, options: null, fk: null, config: {} },
  ],
};

export function App() {
  return (
    <div style={{ maxWidth: 480, margin: '2rem auto', fontFamily: 'sans-serif' }}>
      <h1>DynamicForm — Playground</h1>
      <DynamicForm
        schema={schema}
        mode="create"
        onSubmit={(payload) => {
          console.log('payload enviado:', payload);
          alert(JSON.stringify(payload, null, 2));
        }}
      />
    </div>
  );
}
