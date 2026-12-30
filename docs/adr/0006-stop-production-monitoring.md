# ADR 0006 · 운영 모니터링 중단과 t4g.micro 전환

- 상태 — Accepted
- 결정일 — 2026-12-30
- 대체 — [ADR 0004](0004-single-ec2-monitoring.md)

## 배경과 대안

모니터링 네 서비스의 메모리 상한이 864MiB여서 앱과 함께 t4g.micro(1GiB)에 둘 수 없다.
사용자 증가를 예상하지 않아 상시 수집의 필요가 줄었다. small 유지와 모니터링 중단을 비교했다.

## 결정

운영 release는 Prometheus·Grafana·Alertmanager·node_exporter를 정지하고 시작하지 않는다.
앱은 `prod` 프로필만 사용하고 EC2를 t4g.micro로 낮춘다. 로컬 모니터링은 유지한다.

## 결과와 비용

2026-10-06의 서울 On-Demand 추정으로 EC2 비용은 월 약 $15.18에서 $7.59로 줄어든다. 실제 청구액은 할인·세금에 따라 다르다.
운영 지표 이력과 자동 Slack 알림이 없어진다. 장애는 공개 health·앱 로그·AWS 기본 지표로 확인한다.

복원하려면 EC2를 t4g.small 이상으로 먼저 증설한 뒤 이 결정을 적용한 배포 스크립트 변경을 되돌린다.
기존 volume·parameter가 남아 있는지 확인하고 운영 인수를 다시 수행한다.

## 근거

- [이전 운영 관측](../archive/specs/2026-10-06-single-ec2-monitoring-validation.md)
- [현재 배포 절차](../../infra/README.md#애플리케이션-배포)
