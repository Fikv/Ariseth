package fikv.ariseth.modules.core;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.util.function.Supplier;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.dtos.TaskRequestDTO;
import fikv.ariseth.dtos.TaskResponse;
import fikv.ariseth.entities.User;
import fikv.ariseth.modules.proto.v1.CoreServiceGrpc;
import fikv.ariseth.modules.proto.v1.CreateTaskRequest;
import fikv.ariseth.modules.proto.v1.GetUserProfileRequest;
import fikv.ariseth.modules.proto.v1.TaskInfo;
import fikv.ariseth.modules.proto.v1.UserProfile;
import fikv.ariseth.repositories.UserRepository;
import fikv.ariseth.services.TaskService;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import io.grpc.stub.StreamObserver;

/**
 * CoreService implementation. Authentication, capability checks and the acting user are handled by
 * {@link CoreAuthInterceptor}; this class only executes on behalf of {@link CoreAuthInterceptor#CALLER}.
 * It never sets the Spring SecurityContext: the user is passed explicitly to user-scoped service methods.
 */
@Component
public class CoreServiceImpl extends CoreServiceGrpc.CoreServiceImplBase {

	private static final Logger log = LoggerFactory.getLogger(CoreServiceImpl.class);

	private final TaskService taskService;
	private final UserRepository users;

	public CoreServiceImpl(TaskService taskService, UserRepository users) {
		this.taskService = taskService;
		this.users = users;
	}

	@Override
	public void createTask(CreateTaskRequest req, StreamObserver<TaskInfo> out) {
		respond(out, () -> {
			User user = requireUser();
			TaskRequestDTO dto = new TaskRequestDTO(
					req.getTitle(),
					req.hasDescription() ? req.getDescription() : null,
					req.hasStatus() ? req.getStatus() : null,
					req.hasPriority() ? req.getPriority() : null,
					req.hasTag() ? req.getTag() : null,
					req.hasDueDate() && !req.getDueDate().isBlank() ? LocalDate.parse(req.getDueDate()) : null,
					req.hasSortOrder() ? req.getSortOrder() : null,
					req.hasStartsAt() && !req.getStartsAt().isBlank() ? LocalDateTime.parse(req.getStartsAt()) : null,
					req.hasEndsAt() && !req.getEndsAt().isBlank() ? LocalDateTime.parse(req.getEndsAt()) : null,
					req.hasCategoryId() ? req.getCategoryId() : null);
			TaskResponse t = taskService.create(user, dto);
			return TaskInfo.newBuilder()
					.setId(t.id())
					.setTitle(t.title())
					.setStatus(t.status())
					.setDueDate(t.dueDate() == null ? "" : t.dueDate().toString())
					.setCategoryId(t.categoryId() == null ? 0 : t.categoryId())
					.build();
		});
	}

	@Override
	public void getUserProfile(GetUserProfileRequest req, StreamObserver<UserProfile> out) {
		respond(out, () -> {
			CoreAuthInterceptor.Caller c = CoreAuthInterceptor.CALLER.get();
			User user = requireUser();
			return UserProfile.newBuilder()
					.setUserId(user.getId())
					.setLogin(nz(user.getLogin()))
					.setEmail(nz(user.getEmail()))
					.setCreatedAt(user.getCreatedTimestamp() == null ? "" : user.getCreatedTimestamp().toInstant().toString())
					.setLocale(nz(c.locale()))
					.setTimezone(nz(c.timezone()))
					.build();
		});
	}

	private User requireUser() {
		CoreAuthInterceptor.Caller c = CoreAuthInterceptor.CALLER.get();
		if (c == null) {
			throw Status.UNAUTHENTICATED.withDescription("no caller").asRuntimeException();
		}
		return users.findById(c.userId())
				.orElseThrow(() -> Status.NOT_FOUND.withDescription("user not found").asRuntimeException());
	}

	private static <T> void respond(StreamObserver<T> out, Supplier<T> work) {
		T result;
		try {
			result = work.get();
		} catch (StatusRuntimeException e) {
			out.onError(e);
			return;
		} catch (ResponseStatusException e) {
			out.onError(map(e).asRuntimeException());
			return;
		} catch (DateTimeParseException e) {
			out.onError(Status.INVALID_ARGUMENT.withDescription("invalid date: " + e.getParsedString()).asRuntimeException());
			return;
		} catch (RuntimeException e) {
			log.error("CoreService call failed", e);
			out.onError(Status.INTERNAL.withDescription("internal error").asRuntimeException());
			return;
		}
		out.onNext(result);
		out.onCompleted();
	}

	static Status map(ResponseStatusException e) {
		Status base;
		if (e.getStatusCode().value() == HttpStatus.BAD_REQUEST.value()) {
			base = Status.INVALID_ARGUMENT;
		} else if (e.getStatusCode().value() == HttpStatus.NOT_FOUND.value()) {
			base = Status.NOT_FOUND;
		} else if (e.getStatusCode().value() == HttpStatus.UNAUTHORIZED.value()) {
			base = Status.UNAUTHENTICATED;
		} else if (e.getStatusCode().value() == HttpStatus.FORBIDDEN.value()) {
			base = Status.PERMISSION_DENIED;
		} else {
			base = Status.INTERNAL;
		}
		return base.withDescription(e.getReason());
	}

	private static String nz(String s) {
		return s == null ? "" : s;
	}
}
