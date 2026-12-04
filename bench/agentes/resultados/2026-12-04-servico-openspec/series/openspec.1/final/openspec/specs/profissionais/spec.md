# profissionais Specification

## Purpose

Expor os profissionais que atendem na clínica, para que clientes da API saibam com quem é possível agendar consultas.

## Requirements

### Requirement: Listar profissionais
O sistema SHALL responder `GET /profissionais` com status 200 e o corpo `{ profissionais: [{ id, nome, especialidade }] }`, contendo exatamente os profissionais da clínica: `p-1`, Dra. Ana Souza, obstetrícia; e `p-2`, Dr. Bruno Lima, nutrição.

#### Scenario: Listagem dos profissionais
- **WHEN** um cliente faz `GET /profissionais`
- **THEN** a resposta tem status 200 e `profissionais` contém `{ id: "p-1", nome: "Dra. Ana Souza", especialidade: "obstetrícia" }` e `{ id: "p-2", nome: "Dr. Bruno Lima", especialidade: "nutrição" }`
