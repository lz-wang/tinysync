package image

import "strings"

// ImageReference represents a parsed image reference
type ImageReference struct {
	OriginalRef string
	Registry    string
	Namespace   string
	RepoName    string
	Tag         string
}

func ParseReference(ref string) *ImageReference {
	return parseReference(ref, true)
}

func ParseRepository(ref string) *ImageReference {
	return parseReference(ref, false)
}

func (r *ImageReference) FullRepoName() string {
	if r == nil {
		return ""
	}
	if r.Namespace != "" {
		return r.Registry + "/" + r.Namespace + "/" + r.RepoName
	}
	return r.Registry + "/" + r.RepoName
}

func (r *ImageReference) FullName() string {
	if r == nil || r.Tag == "" {
		return r.FullRepoName()
	}
	return r.FullRepoName() + ":" + r.Tag
}

func parseReference(ref string, requireTag bool) *ImageReference {
	ref = strings.TrimSpace(ref)
	if ref == "" {
		return nil
	}

	imageRef := &ImageReference{
		OriginalRef: ref,
	}

	imagePath := ref
	if requireTag {
		lastSlash := strings.LastIndex(ref, "/")
		lastColon := strings.LastIndex(ref, ":")
		imageRef.Tag = "latest"
		if lastColon > lastSlash {
			tag := ref[lastColon+1:]
			if tag == "" {
				return nil
			}
			imageRef.Tag = tag
			imagePath = ref[:lastColon]
		}
	}

	imageParts := strings.Split(normalizeRepo(imagePath), "/")

	if len(imageParts) < 2 {
		return nil
	}

	imageRef.Registry = "docker.io"
	first := imageParts[0]
	if strings.ContainsAny(first, ".:") || first == "localhost" {
		imageRef.Registry = first
		imageParts = imageParts[1:]
	}
	imageRef.Namespace = strings.Join(imageParts[:len(imageParts)-1], "/")
	imageRef.RepoName = imageParts[len(imageParts)-1]
	return imageRef
}
