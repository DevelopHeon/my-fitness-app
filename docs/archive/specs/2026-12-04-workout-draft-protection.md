# 운동 기록 입력 보호 Spec

- 작성일: 2026-12-04
- 기준 commit: `b74ca24a69308943818722cf2a7c19278b8d1f6b`
- 상태: 완료(2026-12-04, 인수 1개는 자동 테스트·코드 경로로만 확인해 미체크). 대상 commit `12ab45f26d99b59a2b89f0b29b7ad57141d900aa`. [완료 기록](#완료-기록)
- 승인: 저장된 네 Spec의 명시적 구현 승인과 Orca Decision Gate 해제 전에는 구현하지 않는다.
- 관련 기준: [Product](../../product.md#운동과-루틴), [Frontend](../../../frontend/README.md), [Testing](../../testing.md)

## 목표와 현재 근거

새 세트 묶음을 입력하다 저장된 세트를 삭제해도 입력을 보존한다. 기존 세트의 수정 입력도 저장·취소 전에
사라지거나, 완료한 것으로 오인되지 않게 한다.

[WorkoutScreen](../../../frontend/src/components/workout/workout-screen.tsx)의 `handleRemoveSet`은 삭제 성공 후
해당 종목의 `setPlans`를 빈 계획으로 교체한다. 임시 저장은 새 세트 묶음만 저장하고 `editingSet`은 저장하지
않는다. `handleComplete`도 새 세트 묶음만 검사한다. 실제 화면 재현 테스트는 아직 실행하지 않았다.

## 범위와 대안

- 포함: 세트 삭제 후 입력 보존, 수정 입력의 임시 저장·복원, 저장하지 않은 수정이 있을 때 운동 완료 차단.
- 포함: 저장·삭제 요청 실패 후 입력 유지, 브라우저 임시 저장 실패의 표시.
- 제외: 타이머, 직전 기록 가져오기, 서버 초안 동기화, 여러 기기 동시 편집, 운동 완료 요약.
- 삭제할 때마다 확인창을 띄우는 대안보다 삭제 대상 외 입력을 보존하는 방식을 선택한다.
  종목 삭제 시 그 종목의 초안과 수정 입력을 정리하는 기존 동작은 유지한다.

## 변경 계약과 설계

1. 저장된 세트 하나를 삭제해도 해당 종목과 다른 종목의 새 세트 묶음 값을 바꾸지 않는다.
   삭제한 세트를 수정 중이었다면 그 세트의 수정 입력만 해제한다.
2. 기존 `my-fitness:workout-draft:<workoutId>` 저장 형식에 선택 값인 `editingSet`을 추가한다.
   기존 `setPlans`만 있는 저장 데이터도 복원한다. 사용자 입력의 저장 위치를 서버로 옮기지 않는다.
3. 복원 시 서버에서 조회한 Workout에 존재하는 종목·세트만 대상으로 삼고, 저장 값의 타입을 검증한다.
   없어진 세트의 수정 입력은 복원하지 않는다. 다른 Workout의 입력과 섞지 않는다.
4. 세트 수정 입력을 연 동안은 저장·취소 후 운동을 완료하도록 안내하고 완료 API를 호출하지 않는다.
   입력값 변경 여부를 추정하는 별도 비교 상태는 만들지 않는다.
5. 수정 저장 성공 시 서버 결과를 반영하고 해당 수정 입력만 지운다. 실패 시 입력을 유지한다.
   취소는 수정 초안을 지우며 서버에 쓰지 않는다.
6. 앱 내 화면 이동·일별 화면 재진입·새로고침 후 새 세트 묶음과 유효한 수정 입력을 이어서 작성한다.
   완료 성공 후에는 해당 Workout의 임시 저장을 지운다.
7. 브라우저 저장이 실패하면 현재 메모리 입력을 유지하고 임시 저장 실패를 표시한다.
   저장 성공 안내를 표시하거나 서버 기록 저장까지 성공한 것으로 안내하지 않는다.

기존 운동·세트 API와 DB 스키마는 바꾸지 않는다. 저장·복원의 데이터 검증과 화면의 완료 가능 여부를 구분하고,
기존 컴포넌트와 필요한 작은 순수 함수 안에서 책임을 나눈다. 새 상태 관리 라이브러리는 추가하지 않는다.

## 인수 기준과 검증

- [x] 새 묶음에 `60kg × 10회 × 3세트`를 입력하고 저장된 다른 세트를 삭제해도 입력이 남는다.
- [x] 삭제 실패 시 기록과 입력을 유지하며 오류를 표시한다.
- [ ] 수정 중인 세트를 삭제하면 그 수정만 닫히고 다른 초안은 남는다. — 현재 UI에 수정 중 행의 삭제 버튼이 없어 직접 재현 불가, 코드 경로와 다른 세트 삭제 시 수정·묶음 입력 유지 테스트로 확인
- [x] 수정 저장 실패 후 재시도할 수 있고, 저장·취소 후에는 남은 묶음 입력을 보존한다.
- [x] 수정 중 운동 완료를 누르면 안내하고 완료 API를 호출하지 않는다.
- [x] 화면 재진입·새로고침에서 입력을 복원한다. 이전 저장 형식과 잘못된 저장 데이터도 안전하게 처리한다.
- [x] 브라우저 저장 실패 시 입력을 유지하고 성공으로 안내하지 않는다.
- [x] 임시 저장 데이터가 없는 종목 삭제와 운동 완료 흐름은 기존대로 동작한다.

프론트 테스트는 기존 Node 테스트 방식과 API·localStorage 경계 대역을 재사용한다. 화면 입력·버튼 동작에서
결과와 API 요청을 검사하고 private 함수명이나 hook 호출 순서에 결합하지 않는다.
추가 테스트는 `frontend/tests/`의 해당 기능 파일에서 `npm test`로 실행되게 한다.

| 실행 위치 | 명령·확인 | 기대 결과 |
| --- | --- | --- |
| `frontend/` | `npm test`, `npm run lint`, `npm run build` | 위 재현·회귀 검사, 타입·정적 PWA 빌드 통과 |
| 저장소 루트 | [Testing의 기본 검증](../../testing.md#기본-검증) | 최종 통합 단계의 필수 검사 통과 |
| 모바일 브라우저 | 삭제·수정·화면 이동·새로고침·저장 실패 확인 | 입력 보존과 안내가 일치 (수동 확인 미수행, 완료 기록 참고) |

## 전체 1차 범위의 구현 순서

사용자가 선택한 1차 범위만 포함한다. 새 worktree를 만들지 않고 현재 Orca 폴더·브랜치에서 순차 실행한다.

| 구현 단위 | Spec·수정 범위 | 선행 작업 | 인수와 검증 |
| --- | --- | --- | --- |
| P1 | 이 Spec: WorkoutScreen·초안 처리·기능 테스트·Product | 네 Spec 승인·Gate 해제 | 이 문서의 인수 기준과 frontend 검사 |
| P2 | [그래프 표시](2026-12-04-dashboard-chart-accuracy.md), [기간 비교](2026-12-04-dashboard-period-comparison.md): DashboardScreen·집계·DTO·기능/API 테스트 | P1 독립 리뷰 통과 | 두 문서의 인수 기준·frontend·dashboard API·아키텍처·컨벤션 검사 |
| P3 | [날짜별 기록 이동](2026-12-04-dashboard-workout-navigation.md): AppShell·DashboardScreen·연결 테스트·소유 문서 | P2 독립 리뷰 통과 | 이동·초안 회귀 검사, 최종 필수 검사 |

각 구현 단위의 독립 리뷰 판정을 확인한 뒤 다음 단위를 시작한다. 전체 구현 후 게시할 트리에서 최종 통합
리뷰·검증을 수행한다. 최종 검증은 `./gradlew checkstyleMain checkstyleTest --no-daemon`,
`./gradlew test --tests 'com.myfitness.architecture.*' --tests 'com.myfitness.convention.*' --no-daemon`,
`./gradlew test --no-daemon`, `./gradlew build --no-daemon`과 frontend의 세 명령을 포함한다.
필수 검사는 완화하지 않는다. Java 변경 시 현재 Checkstyle과 인접 코드의 포맷을 따른다.
현재 Gradle wrapper에 formatter task가 정의돼 있지 않으므로 임의의 formatter를 추가하지 않는다.

구현 전에 [worktree 실행 환경 기준](/Users/gimhuiheon/Documents/study/LLM-Wiki/wiki/standards/worktree-setup.md)과
저장소 실행 안내를 적용하고, 공유 자원을 확인해 앱·통합 테스트를 순차 실행한다.
독립 리뷰는 제품 코드를 수정하지 않는 검사 경로를 사용하고 실행 전후 소스 diff를 대조한다.
구현 중 commit·push·PR은 이 Spec의 승인만으로 허용하지 않는다. 별도 게시 권한은 저장소 정책을 따른다.

## 근거·문서 갱신·완료 조건

Wiki의 전체 영역 기준은 `fc94994b709d97f2dadd55deb3cda208df05fd4c`, 아키텍처 보완 기준은
`d385bb58e171fdc406819177fd959a625e40585b`다. 출처 문서와 raw manifest의 revision·수집 범위를 확인했다.
두 commit은 현재 HEAD의 조상이며 관련 이력과 diff를 대조했다. 전체 기준 이후 백엔드 공개 경계가 바뀌었고,
아키텍처 기준 이후 관련 변경은 대시보드 정렬 API 테스트의 측정 시각 정밀도 보정이다.
현재 화면과 공개 DTO·API 테스트를 설계 근거로 삼았으며 기존 사용자 변경은 발견되지 않았다.

구현 시 Product의 운동·루틴 절에 초안 보존·수정·완료 조건을 반영한다. frontend/README와 Testing은
실행·검증 경로가 바뀔 때만 갱신한다. 저장소 AGENTS의 특정 브랜치 강제 문구 제거는 사용자의 별도 요청이다.
아키텍처 전환과 중요한 기술 선택이 없어 새 ADR·용어집은 만들지 않는다.

인수와 필수 검증이 끝나면 완료일·검증 대상 commit·실행 명령과 결과·미검증 범위·현재 소유 문서 링크를
기록하고 `docs/archive/specs/`로 이동한다. 실제 결과는 아래 완료 기록에 있다.

## 완료 기록

- 완료일: 2026-12-04
- 대상 commit: `12ab45f26d99b59a2b89f0b29b7ad57141d900aa` (브랜치 `DevelopHeon/chore-start-dev-workflow`, push 전).
  구현 commit은 P1 `b8f9f62`, P2 API `5e1aeac`, P2·P3 화면 `0aab4b6`, 문서 `12ab45f`이며 대상 tree
  `1b8a5bf98a4396ddc7eb5bd44f8fa580c0945077`은 최종 통합 리뷰를 통과한 작업 트리와 같다.
- 구현 단위별 독립 리뷰와 최종 통합 재리뷰 r1에서 PASS를 받았다. 리뷰 지적(scope 왕복 시 선택·툴팁 재표시,
  완료 후 임시 저장 삭제 실패)은 재현 테스트를 먼저 실패시킨 뒤 수정했다.
- 현재 계약은 [Product의 운동과 루틴](../../product.md#운동과-루틴)과
  [신체 기록과 대시보드](../../product.md#신체-기록과-대시보드), 수동 확인 항목은
  [Testing](../../testing.md#수동-확인과-결과-기록)이 소유한다.

### 최종 검증 결과

Java 21.0.11, Node 22.23.4에서 순차 실행했다.

| 위치 | 명령 | 종료 코드 | 결과 |
| --- | --- | --- | --- |
| 루트 | `./gradlew checkstyleMain checkstyleTest --no-daemon` | 0 | |
| 루트 | `./gradlew test --tests 'com.myfitness.architecture.*' --tests 'com.myfitness.convention.*' --no-daemon` | 0 | |
| 루트 | `./gradlew test --no-daemon` | 1 → 0 | 1회차 `FoodPhotoImagePreparerTest`의 30초 하위 프로세스 대기 초과, 재실행 통과(252개) |
| 루트 | `./gradlew build --no-daemon` | 1 → 0 | 1회차 `:frontendBuild`에서 Next.js `SecurityFatalError`, 재실행 통과 |
| `frontend/` | `npm test` | 0 | 58개 통과 |
| `frontend/` | `npm run lint` | 0 | |
| `frontend/` | `npm run build` | 1 → 0 | 1회차 Next.js `SecurityFatalError`, 재실행에서 같은 경고 후 `PWA assets verified` |
| 루트 | `git diff --check b74ca24` | 0 | |

1회차 실패한 두 검사는 이번 변경이 없는 AI 코드·빌드 설정·frontend 의존성에서 발생했다.
재실행 성공은 Next.js 취약 버전 경고의 해소를 뜻하지 않는다.

### 미검증 범위

- 실기기 모바일 터치·키보드·화면 읽기 도구와 이 Spec 검증 표의 모바일 브라우저 수동 확인은 수행하지 않았다.
  자동 테스트는 Node의 컴포넌트 driver와 API·localStorage 대역으로 화면 상태를 확인한다.
- 인수 기준 "수정 중인 세트를 삭제"는 완전 충족으로 체크하지 않았다. 사유는 해당 항목에 적었다.
- 사진 테스트 대기 초과와 Next.js 빌드 실패가 기준 commit에서도 같게 발생하는지는 독립 리뷰에서 별도 재현으로
  확인하지 못했다. 사진 처리 대기 원인과 Next.js 취약점의 실제 공격 경로도 확인하지 않았다.
- 임시 저장 실패 중 앱 메뉴로 이동하면 메모리 입력이 사라진다. 이 Spec은 화면 밖 이동 차단을 설계하지 않았으며
  현재 동작은 Product에 기록했다. 후속 처리 여부는 사용자 결정이다.
