package com.myfitness.dashboard.presentation.controller;

import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static com.myfitness.test.security.TestSecurity.authenticatedUser;
import com.myfitness.exercise.domain.model.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest
@Transactional
class DashboardApiIntegrationTest {
    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper objectMapper;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(context)
                .apply(springSecurity())
                .build();
    }

    @Test
    @DisplayName("Dashboard에서 운동 빈도와 Volume, 신체 변화, 종목 PR과 추이를 함께 조회한다")
    void returnsWorkoutBodyAndExerciseDashboardMetrics() throws Exception {
        LocalDate today = LocalDate.now();
        long benchPressId = findDefaultExerciseId("벤치프레스");

        createCompletedWorkout(today.minusDays(2), benchPressId, 100, 10, 1L);
        createCompletedWorkout(today.minusDays(9), benchPressId, 80, 10, 1L);

        Instant now = Instant.now();
        createBodyRecord(
                new BigDecimal("72.0"),
                new BigDecimal("18.0"),
                new BigDecimal("34.0"),
                now.minusSeconds(86_400L * 5),
                1L);
        createBodyRecord(
                new BigDecimal("71.0"),
                new BigDecimal("17.5"),
                new BigDecimal("34.5"),
                now.minusSeconds(86_400L),
                1L);

        mockMvc.perform(get("/api/dashboard")
                        .with(authenticatedUser(1L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workout.last7DaysWorkoutCount").value(1))
                .andExpect(jsonPath("$.workout.last30DaysWorkoutCount").value(2))
                .andExpect(jsonPath("$.workout.last7DaysVolume").value(1000))
                .andExpect(jsonPath("$.workout.previous7DaysVolume").value(800))
                .andExpect(jsonPath("$.workout.last7DaysVolumeChangePercentage").value(25))
                .andExpect(jsonPath("$.body.latest.weightKg").value(71))
                .andExpect(jsonPath("$.body.changeFromPrevious.weightKg").value(-1))
                .andExpect(jsonPath("$.body.changeFromPrevious.bodyFatPercentage").value(-0.5))
                .andExpect(jsonPath("$.body.changeFromPrevious.skeletalMuscleKg").value(0.5))
                .andExpect(jsonPath("$.exercises[0].exerciseName").value("벤치프레스"))
                .andExpect(jsonPath("$.exercises[0].maxWeightKg").value(100))
                .andExpect(jsonPath("$.exercises[0].maxEstimatedOneRepMax").value(133.33))
                .andExpect(jsonPath("$.exercises[0].recentRecords.length()").value(2));
    }

    @Test
    @DisplayName("나중에 등록한 과거 기록도 실제 측정일과 운동일 기준으로 오름차순 정렬한다")
    void ordersDashboardHistoryByActualRecordDate() throws Exception {
        LocalDate today = LocalDate.now();
        long benchPressId = findDefaultExerciseId("벤치프레스");

        createCompletedWorkout(today.minusDays(1), benchPressId, 100, 5, 1L);
        createCompletedWorkout(today.minusDays(2), benchPressId, 80, 5, 1L);

        Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
        Instant laterMeasuredAt = now.minus(1, ChronoUnit.DAYS);
        Instant earlierMeasuredAt = now.minus(2, ChronoUnit.DAYS);
        createBodyRecord(
                new BigDecimal("71.0"),
                new BigDecimal("17.5"),
                new BigDecimal("34.5"),
                laterMeasuredAt,
                1L);
        createBodyRecord(
                new BigDecimal("72.0"),
                new BigDecimal("18.0"),
                new BigDecimal("34.0"),
                earlierMeasuredAt,
                1L);

        mockMvc.perform(get("/api/dashboard")
                        .with(authenticatedUser(1L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.body.latest.measuredAt")
                        .value(laterMeasuredAt.toString()))
                .andExpect(jsonPath("$.body.history[0].measuredAt")
                        .value(earlierMeasuredAt.toString()))
                .andExpect(jsonPath("$.body.history[1].measuredAt")
                        .value(laterMeasuredAt.toString()))
                .andExpect(jsonPath("$.exercises[0].recentRecords[0].workoutDate")
                        .value(today.minusDays(2).toString()))
                .andExpect(jsonPath("$.exercises[0].recentRecords[1].workoutDate")
                        .value(today.minusDays(1).toString()));
    }

    @Test
    @DisplayName("최근 30일 Volume을 운동 카테고리별 일자 단위로 제공한다")
    void returnsDailyVolumeByExerciseCategory() throws Exception {
        LocalDate today = LocalDate.now();
        long benchPressId = findDefaultExerciseId("벤치프레스");
        long squatId = findDefaultExerciseId("스쿼트");

        createCompletedWorkout(today.minusDays(1), benchPressId, 100, 10, 1L);
        createCompletedWorkout(today.minusDays(1), squatId, 120, 5, 1L);

        mockMvc.perform(get("/api/dashboard")
                        .with(authenticatedUser(1L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workout.categoryDailyVolumes[0].category")
                        .value("CHEST"))
                .andExpect(jsonPath("$.workout.categoryDailyVolumes[0].dailyVolumes[28].volume")
                        .value(1000))
                .andExpect(jsonPath("$.workout.categoryDailyVolumes[5].category")
                        .value("LEGS"))
                .andExpect(jsonPath("$.workout.categoryDailyVolumes[5].dailyVolumes[28].volume")
                        .value(600));
    }

    @Test
    @DisplayName("Dashboard 집계에는 진행 중 Workout과 다른 사용자의 기록이 포함되지 않는다")
    void excludesInProgressAndOtherUsersFromDashboard() throws Exception {
        LocalDate today = LocalDate.now();
        long benchPressId = findDefaultExerciseId("벤치프레스");

        createCompletedWorkout(today.minusDays(1), benchPressId, 60, 10, 1L);
        createInProgressWorkout(today, benchPressId, 300, 10, 1L);
        createCompletedWorkout(today.minusDays(1), benchPressId, 200, 10, 2L);

        mockMvc.perform(get("/api/dashboard")
                        .with(authenticatedUser(1L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workout.last7DaysWorkoutCount").value(1))
                .andExpect(jsonPath("$.workout.last7DaysVolume").value(600))
                .andExpect(jsonPath("$.exercises[0].maxWeightKg").value(60));
    }

    @Test
    @DisplayName("일별 Volume에 완료 Workout의 완료 세트 수를 날짜와 부위별로 합산해 제공한다")
    void returnsCompletedSetCountPerDayAndCategory() throws Exception {
        LocalDate today = LocalDate.now();
        long benchPressId = findDefaultExerciseId("벤치프레스");
        long squatId = findDefaultExerciseId("스쿼트");

        long zeroWeightWorkoutId = createWorkout(today.minusDays(1), 1L);
        addExerciseWithSets(zeroWeightWorkoutId, benchPressId, 1L,
                """
                {"weightKg":0,"reps":10,"completed":true}""",
                """
                {"weightKg":60,"reps":5,"completed":false}""");
        completeWorkout(zeroWeightWorkoutId, 1L);
        long timedWorkoutId = createWorkout(today.minusDays(1), 1L);
        addExerciseWithSets(timedWorkoutId, squatId, 1L,
                """
                {"weightKg":0,"reps":0,"durationSeconds":60,"completed":true}""",
                """
                {"weightKg":0,"reps":0,"durationSeconds":45,"completed":true}""");
        completeWorkout(timedWorkoutId, 1L);
        completeWorkout(createWorkout(today.minusDays(3), 1L), 1L);
        createInProgressWorkout(today, benchPressId, 100, 5, 1L);
        createCompletedWorkout(today.minusDays(1), benchPressId, 100, 5, 2L);

        mockMvc.perform(get("/api/dashboard")
                        .with(authenticatedUser(1L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workout.dailyVolumes[28].date")
                        .value(today.minusDays(1).toString()))
                .andExpect(jsonPath("$.workout.dailyVolumes[28].volume").value(0))
                .andExpect(jsonPath("$.workout.dailyVolumes[28].completedSetCount").value(3))
                .andExpect(jsonPath("$.workout.dailyVolumes[26].completedSetCount").value(0))
                .andExpect(jsonPath("$.workout.dailyVolumes[29].completedSetCount").value(0))
                .andExpect(jsonPath("$.workout.categoryDailyVolumes[0].category").value("CHEST"))
                .andExpect(jsonPath("$.workout.categoryDailyVolumes[0].dailyVolumes[28].completedSetCount")
                        .value(1))
                .andExpect(jsonPath("$.workout.categoryDailyVolumes[2].dailyVolumes[28].completedSetCount")
                        .value(0))
                .andExpect(jsonPath("$.workout.categoryDailyVolumes[5].category").value("LEGS"))
                .andExpect(jsonPath("$.workout.categoryDailyVolumes[5].dailyVolumes[28].completedSetCount")
                        .value(2))
                .andExpect(jsonPath("$.workout.last7DaysVolume").value(0));
    }

    @Test
    @DisplayName("같은 날 같은 부위의 여러 완료 Workout을 부위별 Volume과 완료 세트 수에 합산한다")
    void sumsSameDayCategoryVolumesAcrossWorkouts() throws Exception {
        LocalDate today = LocalDate.now();
        long benchPressId = findDefaultExerciseId("벤치프레스");
        createCompletedWorkout(today.minusDays(1), benchPressId, 50, 10, 1L);
        createCompletedWorkout(today.minusDays(1), benchPressId, 60, 5, 1L);

        mockMvc.perform(get("/api/dashboard")
                        .with(authenticatedUser(1L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.workout.categoryDailyVolumes[0].category").value("CHEST"))
                .andExpect(jsonPath("$.workout.categoryDailyVolumes[0].dailyVolumes[28].date")
                        .value(today.minusDays(1).toString()))
                .andExpect(jsonPath("$.workout.categoryDailyVolumes[0].dailyVolumes[28].volume")
                        .value(800))
                .andExpect(jsonPath("$.workout.categoryDailyVolumes[0].dailyVolumes[28].completedSetCount")
                        .value(2))
                .andExpect(jsonPath("$.workout.dailyVolumes[28].volume").value(800));
    }

    private long createWorkout(LocalDate date, long userId) throws Exception {
        MvcResult workoutCreated = mockMvc.perform(post("/api/workouts")
                        .with(authenticatedUser(userId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"workoutDate":"%s"}
                                """.formatted(date)))
                .andExpect(status().isCreated())
                .andReturn();
        return json(workoutCreated).path("id").asLong();
    }

    private void addExerciseWithSets(
            long workoutId,
            long exerciseId,
            long userId,
            String... setRequests) throws Exception {
        MvcResult exerciseAdded = mockMvc.perform(post(
                        "/api/workouts/{workoutId}/exercises", workoutId)
                        .with(authenticatedUser(userId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"exerciseType":"DEFAULT","exerciseId":%d}
                                """.formatted(exerciseId)))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode exercises = json(exerciseAdded).path("exercises");
        long workoutExerciseId = exercises.get(exercises.size() - 1).path("id").asLong();

        for (String setRequest : setRequests) {
            mockMvc.perform(post(
                            "/api/workouts/{workoutId}/exercises/{workoutExerciseId}/sets",
                            workoutId, workoutExerciseId)
                            .with(authenticatedUser(userId))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(setRequest))
                    .andExpect(status().isOk());
        }
    }

    private void completeWorkout(long workoutId, long userId) throws Exception {
        mockMvc.perform(patch("/api/workouts/{workoutId}/complete", workoutId)
                        .with(authenticatedUser(userId)))
                .andExpect(status().isOk());
    }

    private void createCompletedWorkout(
            LocalDate date,
            long exerciseId,
            int weightKg,
            int reps,
            long userId) throws Exception {
        MvcResult workoutCreated = mockMvc.perform(post("/api/workouts")
                        .with(authenticatedUser(userId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"workoutDate":"%s"}
                                """.formatted(date)))
                .andExpect(status().isCreated())
                .andReturn();
        long workoutId = json(workoutCreated).path("id").asLong();

        MvcResult exerciseAdded = mockMvc.perform(post(
                        "/api/workouts/{workoutId}/exercises", workoutId)
                        .with(authenticatedUser(userId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"exerciseType":"DEFAULT","exerciseId":%d}
                                """.formatted(exerciseId)))
                .andExpect(status().isOk())
                .andReturn();
        long workoutExerciseId = json(exerciseAdded)
                .path("exercises").get(0).path("id").asLong();

        mockMvc.perform(post(
                        "/api/workouts/{workoutId}/exercises/{workoutExerciseId}/sets",
                        workoutId, workoutExerciseId)
                        .with(authenticatedUser(userId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"weightKg":%d,"reps":%d,"completed":true}
                                """.formatted(weightKg, reps)))
                .andExpect(status().isOk());

        mockMvc.perform(patch("/api/workouts/{workoutId}/complete", workoutId)
                        .with(authenticatedUser(userId)))
                .andExpect(status().isOk());
    }

    private void createInProgressWorkout(
            LocalDate date,
            long exerciseId,
            int weightKg,
            int reps,
            long userId) throws Exception {
        MvcResult workoutCreated = mockMvc.perform(post("/api/workouts")
                        .with(authenticatedUser(userId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"workoutDate":"%s"}
                                """.formatted(date)))
                .andExpect(status().isCreated())
                .andReturn();
        long workoutId = json(workoutCreated).path("id").asLong();

        MvcResult exerciseAdded = mockMvc.perform(post(
                        "/api/workouts/{workoutId}/exercises", workoutId)
                        .with(authenticatedUser(userId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"exerciseType":"DEFAULT","exerciseId":%d}
                                """.formatted(exerciseId)))
                .andExpect(status().isOk())
                .andReturn();
        long workoutExerciseId = json(exerciseAdded)
                .path("exercises").get(0).path("id").asLong();

        mockMvc.perform(post(
                        "/api/workouts/{workoutId}/exercises/{workoutExerciseId}/sets",
                        workoutId, workoutExerciseId)
                        .with(authenticatedUser(userId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"weightKg":%d,"reps":%d,"completed":true}
                                """.formatted(weightKg, reps)))
                .andExpect(status().isOk());
    }

    private void createBodyRecord(
            BigDecimal weightKg,
            BigDecimal bodyFatPercentage,
            BigDecimal skeletalMuscleKg,
            Instant measuredAt,
            long userId) throws Exception {
        mockMvc.perform(post("/api/body-records")
                        .with(authenticatedUser(userId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "weightKg":%s,
                                  "bodyFatPercentage":%s,
                                  "skeletalMuscleKg":%s,
                                  "measuredAt":"%s",
                                  "memo":null
                                }
                                """.formatted(
                                        weightKg,
                                        bodyFatPercentage,
                                        skeletalMuscleKg,
                                        measuredAt)))
                .andExpect(status().isCreated());
    }

    private long findDefaultExerciseId(String name) throws Exception {
        JsonNode exercises = json(mockMvc.perform(get("/api/exercises")
                        .with(authenticatedUser(1L)))
                .andExpect(status().isOk())
                .andReturn());
        for (JsonNode exercise : exercises) {
            if ("DEFAULT".equals(exercise.path("type").asText())
                    && name.equals(exercise.path("name").asText())) {
                return exercise.path("id").asLong();
            }
        }
        throw new AssertionError("기본 운동을 찾지 못했습니다: " + name);
    }

    private JsonNode json(MvcResult result) throws Exception {
        return objectMapper.readTree(result.getResponse().getContentAsString());
    }
}
