package fikv.ariseth.repositories;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.rest.core.annotation.RepositoryRestResource;

import fikv.ariseth.entities.Note;

@RepositoryRestResource(exported = false)
public interface NoteRepository extends JpaRepository<Note, Long> {

	List<Note> findByUserIdOrderByPathAsc(Long userId);

	Optional<Note> findByIdAndUserId(Long id, Long userId);

	Optional<Note> findByUserIdAndPath(Long userId, String path);

	long countByUserId(Long userId);
}
