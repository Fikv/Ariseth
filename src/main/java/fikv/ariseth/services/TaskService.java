package fikv.ariseth.services;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.dtos.TaskRequestDTO;
import fikv.ariseth.dtos.TaskResponse;
import fikv.ariseth.entities.DayPlanner;
import fikv.ariseth.entities.Task;
import fikv.ariseth.entities.TaskPriority;
import fikv.ariseth.entities.TaskStatus;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.DayPlannerRepository;
import fikv.ariseth.repositories.TaskRepository;

@Service
@Transactional
public class TaskService {

	private final TaskRepository taskRepository;
	private final DayPlannerRepository dayPlannerRepository;
	private final CurrentUserService currentUserService;

	public TaskService(
			TaskRepository taskRepository,
			DayPlannerRepository dayPlannerRepository,
			CurrentUserService currentUserService
	) {
		this.taskRepository = taskRepository;
		this.dayPlannerRepository = dayPlannerRepository;
		this.currentUserService = currentUserService;
	}

	@Transactional(readOnly = true)
	public List<TaskResponse> listMine() {
		User user = currentUserService.requireUser();
		return taskRepository.findAllForUser(user.getId()).stream().map(this::toResponse).toList();
	}

	@Transactional(readOnly = true)
	public long countOpenMine() {
		User user = currentUserService.requireUser();
		return taskRepository.countOpenForUser(user.getId(), TaskStatus.DONE);
	}

	public TaskResponse create(TaskRequestDTO req) {
		User user = currentUserService.requireUser();
		String title = requireTitle(req.title());
		LocalDate due = req.dueDate() != null ? req.dueDate() : LocalDate.now();
		DayPlanner plan = ensureDayPlan(user, due);

		Task task = new Task();
		task.setDayPlan(plan);
		task.setTitle(title);
		task.setDescription(blankToNull(req.description()));
		task.setStatus(TaskStatus.fromApi(req.status()));
		task.setPriority(TaskPriority.fromApi(req.priority()));
		task.setTag(blankToNull(req.tag()));
		task.setSortOrder(req.sortOrder() != null ? req.sortOrder() : 0);
		applyTimes(task, req.startsAt(), req.endsAt());
		if (task.getStatus() == TaskStatus.DONE) {
			task.setCompletedTimestamp(LocalDateTime.now());
		}

		return toResponse(taskRepository.save(task));
	}

	public TaskResponse update(Long id, TaskRequestDTO req) {
		User user = currentUserService.requireUser();
		Task task = taskRepository.findByIdForUser(id, user.getId())
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Task not found"));

		if (req.title() != null) {
			task.setTitle(requireTitle(req.title()));
		}
		if (req.description() != null) {
			task.setDescription(blankToNull(req.description()));
		}
		if (req.status() != null) {
			task.setStatus(TaskStatus.fromApi(req.status()));
		}
		if (req.priority() != null) {
			task.setPriority(TaskPriority.fromApi(req.priority()));
		}
		if (req.tag() != null) {
			task.setTag(blankToNull(req.tag()));
		}
		if (req.sortOrder() != null) {
			task.setSortOrder(req.sortOrder());
		}
		if (req.dueDate() != null && !req.dueDate().equals(task.getDayPlan().getPlanDate())) {
			DayPlanner plan = ensureDayPlan(user, req.dueDate());
			task.setDayPlan(plan);
		}
		if (req.startsAt() != null || req.endsAt() != null) {
			applyTimes(
					task,
					req.startsAt() != null ? req.startsAt() : task.getStartsAt(),
					req.endsAt() != null ? req.endsAt() : task.getEndsAt()
			);
		}

		return toResponse(taskRepository.save(task));
	}

	public void delete(Long id) {
		User user = currentUserService.requireUser();
		Task task = taskRepository.findByIdForUser(id, user.getId())
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Task not found"));
		taskRepository.delete(task);
	}

	private DayPlanner ensureDayPlan(User user, LocalDate date) {
		return dayPlannerRepository.findByUserAndPlanDate(user, date).orElseGet(() -> {
			LocalDateTime now = LocalDateTime.now();
			DayPlanner plan = new DayPlanner();
			plan.setUser(user);
			plan.setPlanDate(date);
			plan.setCreatedTimestamp(now);
			plan.setUpdatedTimestamp(now);
			return dayPlannerRepository.save(plan);
		});
	}

	private TaskResponse toResponse(Task task) {
		TaskStatus status = task.getStatus() != null ? task.getStatus() : TaskStatus.TODO;
		int progress = switch (status) {
			case TODO -> 0;
			case IN_PROGRESS -> 50;
			case DONE -> 100;
		};
		return new TaskResponse(
				task.getId(),
				task.getTitle(),
				task.getDescription(),
				status.toApi(),
				task.getPriority() != null ? task.getPriority().toApi() : TaskPriority.MEDIUM.toApi(),
				task.getTag(),
				task.getDayPlan() != null ? task.getDayPlan().getPlanDate() : null,
				task.getSortOrder(),
				progress,
				task.getStartsAt(),
				task.getEndsAt(),
				task.getCreatedTimestamp(),
				task.getUpdatedTimestamp()
		);
	}

	private static void applyTimes(Task task, LocalDateTime startsAt, LocalDateTime endsAt) {
		task.setStartsAt(startsAt);
		task.setEndsAt(endsAt);
	}

	private static String requireTitle(String title) {
		if (title == null || title.isBlank()) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Title is required");
		}
		String trimmed = title.trim();
		if (trimmed.length() > 120) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Title is too long");
		}
		return trimmed;
	}

	private static String blankToNull(String value) {
		if (value == null) {
			return null;
		}
		String trimmed = value.trim();
		return trimmed.isEmpty() ? null : trimmed;
	}
}
