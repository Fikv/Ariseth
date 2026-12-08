package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.UserRepository;

class CurrentUserServiceTest {

	private final UserRepository repo = mock(UserRepository.class);
	private final CurrentUserService service = new CurrentUserService(repo);

	@AfterEach
	void clear() {
		SecurityContextHolder.clearContext();
	}

	private static void assertUnauthorized(Throwable t) {
		assertThat(t).isInstanceOfSatisfying(ResponseStatusException.class,
				e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));
	}

	@Test
	void noAuthenticationIs401() {
		SecurityContextHolder.clearContext();
		assertThatThrownBy(service::requireUser).satisfies(CurrentUserServiceTest::assertUnauthorized);
		verifyNoInteractions(repo);
	}

	@Test
	void unauthenticatedTokenIs401() {
		SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken("john", "pw"));
		assertThatThrownBy(service::requireUser).satisfies(CurrentUserServiceTest::assertUnauthorized);
		verifyNoInteractions(repo);
	}

	@Test
	void authenticatedUserIsLoadedByLogin() {
		User u = new User();
		u.setId(3L);
		u.setLogin("john");
		when(repo.findByLogin("john")).thenReturn(Optional.of(u));
		SecurityContextHolder.getContext().setAuthentication(
				new UsernamePasswordAuthenticationToken("john", null, List.of()));

		assertThat(service.requireUser()).isSameAs(u);
	}

	@Test
	void authenticatedButDeletedUserIs401() {
		when(repo.findByLogin("ghost")).thenReturn(Optional.empty());
		SecurityContextHolder.getContext().setAuthentication(
				new UsernamePasswordAuthenticationToken("ghost", null, List.of()));

		assertThatThrownBy(service::requireUser).satisfies(CurrentUserServiceTest::assertUnauthorized);
	}

	@Test
	void authenticationWithNullNameIs401() {
		TestingAuthenticationToken auth = new TestingAuthenticationToken((Object) null, null, "ROLE_X");
		auth.setAuthenticated(true);
		SecurityContextHolder.getContext().setAuthentication(auth);
		assertThatThrownBy(service::requireUser).satisfies(CurrentUserServiceTest::assertUnauthorized);
	}

	@Test
	void anonymousTokenDoesNotMatchAnyRealUser() {
		when(repo.findByLogin("anonymousUser")).thenReturn(Optional.empty());
		SecurityContextHolder.getContext().setAuthentication(new AnonymousAuthenticationToken(
				"key", "anonymousUser", AuthorityUtils.createAuthorityList("ROLE_ANONYMOUS")));
		assertThatThrownBy(service::requireUser).satisfies(CurrentUserServiceTest::assertUnauthorized);
	}
}
