-- Relatorio do teste de estresse: vazao de processamento (API -> fila -> worker -> gateway -> banco)
-- docker compose exec -T postgres psql -U <user> -d <db> -f - < stress/report.sql

\echo '== pagamentos por status'
SELECT status, count(*) FROM payments GROUP BY status ORDER BY 2 DESC;

\echo '== vazao'
SELECT
  count(*)                                                          AS total,
  count(*) FILTER (WHERE processed_at IS NOT NULL)                  AS processados,
  round(extract(epoch FROM max(created_at) - min(created_at))::numeric, 1)   AS janela_criacao_s,
  round(extract(epoch FROM max(processed_at) - min(created_at))::numeric, 1) AS janela_total_s,
  round(count(*) FILTER (WHERE processed_at IS NOT NULL)
        / nullif(extract(epoch FROM max(processed_at) - min(created_at)), 0)::numeric, 1) AS processados_por_s
FROM payments;

\echo '== latencia fim a fim (criacao -> resposta do gateway gravada), em ms'
SELECT
  round(percentile_cont(0.50) WITHIN GROUP (ORDER BY ms)::numeric) AS p50,
  round(percentile_cont(0.95) WITHIN GROUP (ORDER BY ms)::numeric) AS p95,
  round(percentile_cont(0.99) WITHIN GROUP (ORDER BY ms)::numeric) AS p99,
  round(max(ms)::numeric) AS max
FROM (SELECT extract(epoch FROM processed_at - created_at) * 1000 AS ms FROM payments WHERE processed_at IS NOT NULL) t;

\echo '== tentativas no gateway por resultado'
SELECT coalesce(http_status::text, error_code) AS resultado, count(*) FROM gateway_attempts GROUP BY 1 ORDER BY 2 DESC;

\echo '== pagamentos com mais de uma criacao bem-sucedida no gateway (deve ser 0)'
SELECT count(*) AS cobrados_mais_de_uma_vez FROM (
  SELECT payment_id FROM gateway_attempts
  WHERE operation = 'create' AND http_status BETWEEN 200 AND 299
  GROUP BY payment_id HAVING count(*) > 1
) t;
