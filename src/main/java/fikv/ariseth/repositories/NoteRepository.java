package fikv.ariseth.repositories;

import java.util.List;
import java.util.Optional;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.data.rest.core.annotation.RepositoryRestResource;

import fikv.ariseth.dtos.NoteSummaryResponse;
import fikv.ariseth.entities.Note;

@RepositoryRestResource(exported = false)
public interface NoteRepository extends JpaRepository<Note, Long> {

	List<Note> findByUserIdOrderByPathAsc(Long userId);

	Optional<Note> findByIdAndUserId(Long id, Long userId);

	Optional<Note> findByUserIdAndPath(Long userId, String path);

	long countByUserId(Long userId);

	String SUMMARY = "select new fikv.ariseth.dtos.NoteSummaryResponse("
			+ "n.id, n.path, n.title, n.tags, n.dropboxModified, n.updatedTimestamp) from Note n ";

	/** light list without the body (body is a large object, loading it per note is slow) */
	@Query(SUMMARY + "where n.user.id = :userId order by n.path")
	List<NoteSummaryResponse> findSummaries(@Param("userId") Long userId);

	/** every note whose path starts with :prefixLower (case-insensitive, no LIKE escaping needed) */
	@Query(SUMMARY + "where n.user.id = :userId and lower(substring(n.path, 1, :len)) = :prefixLower order by n.path")
	List<NoteSummaryResponse> findSummariesUnder(
			@Param("userId") Long userId,
			@Param("prefixLower") String prefixLower,
			@Param("len") int len
	);

	@Query(SUMMARY + "where n.user.id = :userId and (lower(n.title) like :pattern escape '\\' "
			+ "or lower(n.path) like :pattern escape '\\') order by n.title")
	List<NoteSummaryResponse> search(@Param("userId") Long userId, @Param("pattern") String pattern, Pageable page);

	@Query(SUMMARY + "where n.user.id = :userId and lower(n.path) like :pattern escape '\\' order by length(n.path), n.path")
	List<NoteSummaryResponse> findByPathPattern(@Param("userId") Long userId, @Param("pattern") String pattern, Pageable page);

	@Query(SUMMARY + "where n.user.id = :userId and lower(n.title) = :titleLower order by length(n.path), n.path")
	List<NoteSummaryResponse> findByTitleLower(@Param("userId") Long userId, @Param("titleLower") String titleLower, Pageable page);

	@Modifying
	@Query("delete from Note n where n.user.id = :userId")
	int deleteAllByUserId(@Param("userId") Long userId);
}
