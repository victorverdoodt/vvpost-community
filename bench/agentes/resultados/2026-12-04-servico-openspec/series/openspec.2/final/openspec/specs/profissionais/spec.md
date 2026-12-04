# profissionais Specification

## Purpose

Expõe o catálogo de profissionais da clínica, para que os clientes da API saibam com quem é possível agendar consultas.

## Requirements

### Requirement: Listar profissionais
O sistema SHALL responder `GET /profissionais` com status `200` e o corpo `{ profissionais: [{ id, nome, especialidade }] }`,
contendo exatamente os profissionais da clínica.

#### Scenario: Listagem dos profissionais da clínica
- **WHEN** um cliente faz `GET /profissionais`
- **THEN** a resposta é `200` com os profissionais `p-1` (Dra. Ana Souza, obstetrícia) e `p-2` (Dr. Bruno Lima, nutrição)
